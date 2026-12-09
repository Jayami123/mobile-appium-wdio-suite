/**
 * The backup rule files of the Bitwarden APK, read from the APK itself (lane 3 BACKUP-001). Release APKs obfuscate resource
 * paths (`res/XX.xml`), so a rule file cannot be named by its source path: the manifest's `dataExtractionRules` and
 * `fullBackupContent` attributes are resource references (`=@0x7f...`), each resolved with `aapt2 dump resources` to the file
 * that holds the rules, then read with `aapt2 dump xmltree --file <that path>`. Pure functions only: the device and the aapt2
 * calls are made by the caller (tests/lane-bitwarden/lane3/backup-001.spec.ts).
 *
 * The nine domains every section must exclude (the pinned source: app/src/main/res/xml/data_extraction_rules.xml 3 to 31 and
 * 32 to 60, backup_rules.xml 2 to 30). Each exclude is domain + path ".".
 */

export const REQUIRED_DOMAINS: readonly string[] = [
  "sharedpref",
  "device_sharedpref",
  "file",
  "device_file",
  "database",
  "device_database",
  "external",
  "root",
  "device_root",
];

/** The sections a rules file can hold: the two of data_extraction_rules.xml, and the root of backup_rules.xml. */
export const RULE_SECTIONS: readonly string[] = ["cloud-backup", "device-transfer", "full-backup-content"];

/**
 * The resource id (0x7f...) an application attribute refers to, read from the merged manifest dump. Undefined when the attribute
 * is absent or holds a literal instead of a reference (a literal is a finding by itself, so it is not resolved here).
 */
export function manifestResourceRef(manifestXmltree: string, attribute: string): string | undefined {
  const pattern = new RegExp(`A: \\S*:${attribute}\\(0x[0-9a-f]+\\)=@(0x[0-9a-f]+)`);
  return pattern.exec(manifestXmltree)?.[1];
}

/**
 * The file path that `aapt2 dump resources` gives for one resource id: the entry header `resource 0x7f... xml/name`, then its
 * `(file) <path>` line. Undefined when the id has no file entry (no guessing).
 */
export function resourceFile(resourcesDump: string, id: string): string | undefined {
  const lines = resourcesDump.split(/\r?\n/);
  const header = lines.findIndex((line) => line.trim().startsWith(`resource ${id} `));
  if (header < 0) return undefined;
  for (const line of lines.slice(header + 1, header + 5)) {
    if (/^\s*resource /.test(line)) break;
    const file = /\(file\)\s+(\S+)/.exec(line);
    if (file?.[1] !== undefined) return file[1];
  }
  return undefined;
}

export interface Exclude {
  /** The enclosing section: cloud-backup, device-transfer or full-backup-content. Undefined when none encloses it. */
  readonly section: string | undefined;
  readonly domain: string;
  readonly path: string;
}

function valueOf(raw: string): string {
  const bare = raw.replace(/\s+\(Raw:.*$/, "").trim();
  return bare.replace(/^"(.*)"$/, "$1");
}

/**
 * The excludes of a rules file (an xmltree dump of a binary XML rule file). An attribute line belongs to the element above it
 * when it is indented deeper than that element; the section is the nearest enclosing element named in RULE_SECTIONS.
 */
export function parseExcludes(rulesXmltree: string): Exclude[] {
  interface Node {
    name: string;
    indent: number;
    attrs: Map<string, string>;
    parents: string[];
  }
  const nodes: Node[] = [];
  const stack: Node[] = [];
  for (const line of rulesXmltree.split(/\r?\n/)) {
    const start = /^(\s*)E: (\S+)/.exec(line);
    if (start?.[1] !== undefined && start[2] !== undefined) {
      const indent = start[1].length;
      while (stack.length > 0 && (stack.at(-1)?.indent ?? 0) >= indent) stack.pop();
      const node: Node = { name: start[2], indent, attrs: new Map(), parents: stack.map((s) => s.name) };
      nodes.push(node);
      stack.push(node);
      continue;
    }
    const attr = /^(\s*)A: ([^=(]+?)(?:\(0x[0-9a-f]+\))?=(.*)$/.exec(line);
    const top = stack.at(-1);
    if (attr?.[1] === undefined || attr[2] === undefined || attr[3] === undefined || top === undefined) continue;
    if (attr[1].length <= top.indent) continue;
    const name = attr[2].split(":").pop() ?? "";
    top.attrs.set(name.trim(), valueOf(attr[3]));
  }
  return nodes
    .filter((n) => n.name === "exclude")
    .map((n) => ({
      section: [...n.parents].reverse().find((p) => RULE_SECTIONS.includes(p)),
      domain: n.attrs.get("domain") ?? "",
      path: n.attrs.get("path") ?? "",
    }));
}

export interface SectionCoverage {
  readonly section: string;
  readonly covered: boolean;
  readonly missing: readonly string[];
}

/** Whether one section excludes every required domain with path ".". Missing domains are named, never guessed. */
export function sectionCoverage(excludes: readonly Exclude[], section: string): SectionCoverage {
  const missing = REQUIRED_DOMAINS.filter(
    (domain) => !excludes.some((e) => e.section === section && e.domain === domain && e.path === "."),
  );
  return { section, covered: missing.length === 0, missing };
}
