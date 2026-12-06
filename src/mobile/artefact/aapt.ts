import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the pinned APK with `aapt2` (host side, on the runner): the permission list from `dump badging` and the exported components from
 * `dump xmltree --file AndroidManifest.xml`, which is the manifest MERGED into the APK (library components included). The parsers are pure and
 * unit-tested on samples shaped like aapt2's output; the first real output is the lane 2 discovery run.
 */

/** The newest `aapt2` under the Android SDK build-tools of the runner, or undefined. */
export function findAapt2(
  env: NodeJS.ProcessEnv = process.env,
  fallbackRoots: readonly string[] = ["/usr/local/lib/android/sdk"],
): string | undefined {
  const roots = [env["ANDROID_HOME"], env["ANDROID_SDK_ROOT"], ...fallbackRoots].filter(
    (d): d is string => d !== undefined && d !== "",
  );
  const found: string[] = [];
  for (const root of roots) {
    const tools = join(root, "build-tools");
    if (!existsSync(tools)) continue;
    for (const version of readdirSync(tools)) {
      const candidate = join(tools, version, "aapt2");
      if (existsSync(candidate)) found.push(candidate);
    }
  }
  found.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return found.at(-1);
}

export function aapt2(args: readonly string[], env: NodeJS.ProcessEnv = process.env): string {
  const tool = findAapt2(env);
  if (tool === undefined) throw new Error("aapt2 not found under the Android SDK build-tools");
  return execFileSync(tool, [...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120_000 });
}

/** `uses-permission:` and `uses-permission-sdk-23:` names from `aapt2 dump badging`. */
export function badgingPermissions(badging: string): string[] {
  const names = new Set<string>();
  for (const line of badging.split(/\r?\n/)) {
    const m = /^uses-permission(?:-sdk-\d+)?: name='([^']+)'/.exec(line);
    if (m?.[1] !== undefined) names.add(m[1]);
  }
  return [...names];
}

export type ComponentKind = "activity" | "activity-alias" | "service" | "receiver" | "provider";

export interface ManifestComponent {
  readonly kind: ComponentKind;
  /** The android:name as written, made fully qualified when it starts with a dot. */
  readonly name: string;
  /** The explicit android:exported value, or undefined when the attribute is absent. */
  readonly exported: boolean | undefined;
  readonly hasIntentFilter: boolean;
  readonly actions: readonly string[];
}

const KINDS: readonly string[] = ["activity", "activity-alias", "service", "receiver", "provider"];

function attrValue(raw: string): string | boolean {
  const quoted = /^"(.*?)"(?:\s*\(Raw:.*)?$/.exec(raw);
  if (quoted?.[1] !== undefined) return quoted[1];
  if (/^true\b/.test(raw)) return true;
  if (/^false\b/.test(raw)) return false;
  const typed = /^\(type 0x12\)(0x[0-9a-f]+)/i.exec(raw);
  if (typed?.[1] !== undefined) return Number(typed[1]) !== 0;
  return raw;
}

/**
 * The components of a manifest from `aapt2 dump xmltree --file AndroidManifest.xml`. A component is exported when its explicit attribute is true,
 * or (no attribute) when it has an intent filter; `isExported` applies that rule. Anything the parser cannot read is left out of the list, so a
 * test pins the count it expects.
 */
export function parseManifestComponents(xmltree: string, packageName: string): ManifestComponent[] {
  const lines = xmltree.split(/\r?\n/);
  const out: ManifestComponent[] = [];
  let current:
    | {
        kind: ComponentKind;
        indent: number;
        name: string;
        exported: boolean | undefined;
        filter: boolean;
        actions: string[];
      }
    | undefined;
  let inFilterAt = -1;
  const flush = (): void => {
    if (current === undefined) return;
    out.push({
      kind: current.kind,
      name: current.name,
      exported: current.exported,
      hasIntentFilter: current.filter,
      actions: current.actions,
    });
    current = undefined;
  };
  for (const line of lines) {
    const e = /^(\s*)E: ([\w-]+)/.exec(line);
    if (e?.[1] !== undefined && e[2] !== undefined) {
      const indent = e[1].length;
      if (current !== undefined && indent <= current.indent) flush();
      if (inFilterAt !== -1 && indent <= inFilterAt) inFilterAt = -1;
      if (KINDS.includes(e[2]))
        current = { kind: e[2] as ComponentKind, indent, name: "", exported: undefined, filter: false, actions: [] };
      else if (current !== undefined && e[2] === "intent-filter") {
        current.filter = true;
        inFilterAt = indent;
      }
      continue;
    }
    const a = /^\s*A: (?:\S+:)?([\w-]+)\(0x[0-9a-f]+\)=(.*)$/i.exec(line);
    if (a?.[1] === undefined || a[2] === undefined || current === undefined) continue;
    const value = attrValue(a[2].trim());
    if (a[1] === "name" && typeof value === "string") {
      if (inFilterAt !== -1) current.actions.push(value);
      else if (current.name === "") current.name = value.startsWith(".") ? `${packageName}${value}` : value;
    } else if (a[1] === "exported" && typeof value === "boolean" && inFilterAt === -1) {
      current.exported = value;
    }
  }
  flush();
  return out;
}

export const isExported = (c: ManifestComponent): boolean =>
  c.exported === undefined ? c.hasIntentFilter : c.exported;

/** The sorted `kind name` strings of the exported components. */
export function exportedSet(components: readonly ManifestComponent[]): string[] {
  return components
    .filter(isExported)
    .map((c) => `${c.kind} ${c.name}`)
    .sort();
}
