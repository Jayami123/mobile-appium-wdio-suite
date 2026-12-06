import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Exported components and the backup flag of the APK as built, read with `aapt2 dump xmltree` (the same tool the badging step
 * uses). The allowlist below is the source manifest of Bitwarden Android v2026.11.1-bwpm (app/src/main/AndroidManifest.xml),
 * each entry with its line number; the built F-Droid APK may differ, so the test compares and reports both.
 */
export interface Component {
  readonly kind: string;
  readonly name: string;
  readonly exported: boolean;
}

export interface ManifestFacts {
  readonly allowBackup: boolean | undefined;
  readonly fullBackupContent: boolean;
  readonly dataExtractionRules: boolean;
  readonly components: readonly Component[];
}

/** Source manifest lines that set `android:exported="true"` (the component name sits two lines above). */
export const SOURCE_EXPORTED: readonly { readonly name: string; readonly line: number }[] = [
  { name: "com.x8bit.bitwarden.MainActivity", line: 54 },
  { name: "com.x8bit.bitwarden.AutofillCallbackActivity", line: 155 },
  { name: "com.x8bit.bitwarden.AuthCallbackActivity", line: 162 },
  { name: "com.x8bit.bitwarden.Autofill.AutofillService", line: 240 },
  { name: "com.x8bit.bitwarden.Accessibility.AccessibilityService", line: 260 },
  { name: "com.x8bit.bitwarden.Autofill.CredentialProviderService", line: 281 },
  { name: "com.x8bit.bitwarden.AutofillTileService", line: 311 },
  { name: "com.x8bit.bitwarden.GeneratorTileService", line: 329 },
  { name: "com.x8bit.bitwarden.MyVaultTileService", line: 347 },
  { name: "com.x8bit.bitwarden.data.platform.service.AuthenticatorBridgeService", line: 363 },
];

const COMPONENT_KINDS = new Set(["activity", "activity-alias", "service", "receiver", "provider"]);

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function truthy(value: string): boolean {
  return /^(true|0xffffffff|\(type 0x12\)0xffffffff)$/.test(value.trim());
}

function attr(line: string): { name: string; value: string } | undefined {
  const m = /^\s*A: ([A-Za-z:_-]+)(?:\(0x[0-9a-f]+\))?=(?:"([^"]*)"|(.*?))(?: \(Raw:.*)?$/.exec(line);
  if (m === null) return undefined;
  return { name: m[1] ?? "", value: m[2] ?? m[3] ?? "" };
}

/** Parses `aapt2 dump xmltree` text. A component without an `exported` attribute counts as not exported (fail safe for an allowlist: it is not listed). */
export function parseManifest(xmltree: string): ManifestFacts {
  let allowBackup: boolean | undefined;
  let fullBackupContent = false;
  let dataExtractionRules = false;
  const components: Component[] = [];
  let currentKind: string | undefined;
  let currentIndent = -1;
  let name = "";
  let exported = false;
  const flush = (): void => {
    if (currentKind !== undefined && name !== "") components.push({ kind: currentKind, name, exported });
    currentKind = undefined;
    name = "";
    exported = false;
  };
  let inApplication = false;
  for (const line of xmltree.split(/\r?\n/)) {
    const element = /^\s*E: ([A-Za-z-]+)/.exec(line);
    if (element !== null) {
      const tag = element[1] ?? "";
      if (currentKind !== undefined && indentOf(line) <= currentIndent) flush();
      if (tag === "application") inApplication = true;
      else if (inApplication && COMPONENT_KINDS.has(tag) && currentKind === undefined) {
        currentKind = tag;
        currentIndent = indentOf(line);
      }
      continue;
    }
    const a = attr(line);
    if (a === undefined) continue;
    if (currentKind !== undefined && indentOf(line) === currentIndent + 2) {
      if (a.name === "android:name") name = a.value;
      if (a.name === "android:exported") exported = truthy(a.value);
    } else if (currentKind === undefined && inApplication) {
      if (a.name === "android:allowBackup") allowBackup = truthy(a.value);
      if (a.name === "android:fullBackupContent") fullBackupContent = true;
      if (a.name === "android:dataExtractionRules") dataExtractionRules = true;
    }
  }
  flush();
  return { allowBackup, fullBackupContent, dataExtractionRules, components };
}

/** Normalises a component name: a leading dot is the package. */
export function fullName(name: string, pkg: string): string {
  return name.startsWith(".") ? `${pkg}${name}` : name;
}

export interface AllowlistDiff {
  readonly unexpected: readonly string[];
  readonly missing: readonly string[];
}

/** Exported components of the build compared with the source allowlist. Fail safe: an empty build list reports everything missing. */
export function diffExported(facts: ManifestFacts, pkg: string): AllowlistDiff {
  const built = new Set(facts.components.filter((c) => c.exported).map((c) => fullName(c.name, pkg)));
  const allowed = new Set(SOURCE_EXPORTED.map((e) => e.name));
  return {
    unexpected: [...built].filter((n) => !allowed.has(n)).sort(),
    missing: [...allowed].filter((n) => !built.has(n)).sort(),
  };
}

/** Finds aapt2 as bw-evidence.sh does (ANDROID_HOME, ANDROID_SDK_ROOT, the runner's SDK), newest build-tools first. */
export function findAapt2(): string | undefined {
  const roots = [process.env["ANDROID_HOME"], process.env["ANDROID_SDK_ROOT"], "/usr/local/lib/android/sdk"];
  for (const root of roots) {
    if (root === undefined || root === "") continue;
    const tools = join(root, "build-tools");
    if (!existsSync(tools)) continue;
    const versions = readdirSync(tools)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .reverse();
    for (const v of versions) {
      const candidate = join(tools, v, "aapt2");
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

export async function dumpManifest(apkPath: string): Promise<string> {
  const aapt2 = findAapt2();
  if (aapt2 === undefined) throw new Error("manifest: aapt2 not found on the runner");
  const { stdout } = await execFileAsync(aapt2, ["dump", "xmltree", "--file", "AndroidManifest.xml", apkPath], {
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}
