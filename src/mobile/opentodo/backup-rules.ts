/**
 * Parsers for the backup attributes of an installed APK, read with aapt2. The release APK has obfuscated resource paths, so
 * `aapt2 dump xmltree --file res/xml/<name>.xml` cannot find the rules by their source name. The manifest gives the rules as
 * a resource id (`android:dataExtractionRules(0x...)=@0x7f...`); `aapt2 dump resources` maps that id to its file path.
 * Pure: the text is passed in, nothing runs here.
 */

export interface Exclude {
  readonly section: "cloud-backup" | "device-transfer" | "other";
  readonly domain: string;
  readonly path: string;
}

/** The resource id a manifest attribute points to (`@0x7f...`), or undefined when the attribute is a literal or absent. */
export function manifestResourceRef(tree: string, attr: string): string | undefined {
  for (const line of tree.split(/\r?\n/)) {
    if (!line.includes(`android:${attr}`)) continue;
    const m = /=@(0x[0-9a-fA-F]+)/.exec(line);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

/** The literal value of a manifest attribute (`android:allowBackup(...)=false`), or undefined. */
export function manifestLiteral(tree: string, attr: string): string | undefined {
  for (const line of tree.split(/\r?\n/)) {
    if (!line.includes(`android:${attr}`)) continue;
    const m = /=(\S+)\s*$/.exec(line.trim());
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

/** The file path of a resource id, from `aapt2 dump resources` (a `resource 0x... xml/name` block with a `(file) res/...` line). */
export function resourceFile(dump: string, id: string): string | undefined {
  const lines = dump.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith(`resource ${id} `));
  if (at < 0) return undefined;
  for (let i = at + 1; i < lines.length && i < at + 6; i += 1) {
    const line = lines[i] ?? "";
    if (line.startsWith("resource ")) return undefined;
    const m = /\(file\)\s+(\S+)/.exec(line);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

/** The exclude elements of a rules file (xmltree), with the section they sit in. */
export function parseExcludes(tree: string): Exclude[] {
  const out: Exclude[] = [];
  let section: Exclude["section"] = "other";
  let current: { domain: string | undefined; path: string | undefined } | undefined;
  const flush = (): void => {
    if (current !== undefined && current.domain !== undefined && current.path !== undefined) {
      out.push({ section, domain: current.domain, path: current.path });
    }
    current = undefined;
  };
  for (const raw of tree.split(/\r?\n/)) {
    const line = raw.trim();
    const elem = /^E: ([\w-]+)/.exec(line);
    if (elem !== null) {
      flush();
      const name = elem[1] ?? "";
      if (name === "cloud-backup" || name === "device-transfer") section = name;
      else if (name === "exclude") current = { domain: undefined, path: undefined };
      continue;
    }
    const attr = /^A: (?:[\w-]+:)?(domain|path)(?:\([^)]*\))?="([^"]*)"/.exec(line);
    if (attr !== null && current !== undefined) {
      if (attr[1] === "domain") current.domain = attr[2];
      else current.path = attr[2];
    }
  }
  flush();
  return out;
}

/** True when the rules exclude the four domains the case requires in both sections (root, sharedpref, database, file). */
export function coversRequiredDomains(excludes: readonly Exclude[]): boolean {
  const required = ["root", "sharedpref", "database", "file"] as const;
  return (["cloud-backup", "device-transfer"] as const).every((section) =>
    required.every((domain) => excludes.some((e) => e.section === section && e.domain === domain && e.path === ".")),
  );
}
