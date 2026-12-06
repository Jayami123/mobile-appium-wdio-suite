/**
 * The static backup rules of P3-AF-BACKUP-001 (lane 3, docs/plans/2026-12-06-p3-af-lane3.md, finding P3-AF-FIND-002). The input
 * is the merged manifest of the pinned APK from `aapt2 dump xmltree --file AndroidManifest.xml` (aapt.ts): the attributes
 * of `application` and `uses-sdk` only. Pure: no device, no file read. A missing attribute is `undefined` or `false`, never
 * a guess.
 *
 * Reading: on Android 12 (API 31) and later, an app's backup is governed by `dataExtractionRules` when it is set, and by
 * `fullBackupContent` otherwise. The APK sets neither. Its `allowBackup` is false, so the local transport's full backup is
 * refused (the dynamic half). The static gap is therefore the absence of explicit rules at a target of API 31 or later:
 * a hardening gap, recorded as an OBSERVATION, not a failure.
 */

/** The API level from which dataExtractionRules governs backup (Android 12). */
export const RULES_API_LEVEL = 31;

export interface ManifestBackupRules {
  /** uses-sdk targetSdkVersion, or undefined when the dump has none. */
  readonly targetSdk: number | undefined;
  /** application allowBackup: true, false, or undefined when the attribute is absent. */
  readonly allowBackup: boolean | undefined;
  /** True when the application element names a dataExtractionRules resource. */
  readonly dataExtractionRules: boolean;
  /** True when the application element names a fullBackupContent resource. */
  readonly fullBackupContent: boolean;
}

interface Element {
  readonly name: string;
  readonly indent: number;
  readonly attrs: Map<string, string>;
}

/** The value of one attribute line: the text before the "(Raw: ...)" note, with one pair of quotes removed. */
function valueOf(raw: string): string {
  const bare = raw.replace(/\s+\(Raw:.*$/, "").trim();
  return bare.replace(/^"(.*)"$/, "$1");
}

/**
 * Reads the attributes of the `application` and `uses-sdk` elements from an xmltree dump. An attribute line belongs to the
 * element above it when it is indented deeper than that element's start tag: aapt2 prints each element's attributes
 * straight after its start tag, before its children.
 */
export function parseManifestBackupRules(xmltree: string): ManifestBackupRules {
  const elements: Element[] = [];
  let current: Element | undefined;
  for (const line of xmltree.split(/\r?\n/)) {
    const start = /^(\s*)E: (\S+)/.exec(line);
    if (start?.[1] !== undefined && start[2] !== undefined) {
      current = { name: start[2], indent: start[1].length, attrs: new Map() };
      elements.push(current);
      continue;
    }
    const attr = /^(\s*)A: (.*?)(?:\(0x[0-9a-f]+\))?=(.*)$/.exec(line);
    if (attr?.[1] === undefined || attr[2] === undefined || attr[3] === undefined || current === undefined) continue;
    if (attr[1].length <= current.indent) continue;
    const name = attr[2].split(":").pop() ?? "";
    current.attrs.set(name, valueOf(attr[3]));
  }
  const application = elements.find((e) => e.name === "application");
  const sdk = elements.find((e) => e.name === "uses-sdk");
  const target = sdk?.attrs.get("targetSdkVersion");
  const allow = application?.attrs.get("allowBackup");
  return {
    targetSdk: target !== undefined && /^\d+$/.test(target) ? Number(target) : undefined,
    allowBackup: allow === "true" ? true : allow === "false" ? false : undefined,
    dataExtractionRules: application?.attrs.has("dataExtractionRules") ?? false,
    fullBackupContent: application?.attrs.has("fullBackupContent") ?? false,
  };
}

export interface BackupGap {
  /** True when the hardening gap applies: API 31 or later, allowBackup false, and neither rule set. */
  readonly gap: boolean;
  /** One sentence per rule, for the OBSERVATION line. */
  readonly reasons: readonly string[];
}

/** The static hardening rule. `gap` is false, with the reason named, when a reading is missing (no guessing). */
export function backupHardeningGap(rules: ManifestBackupRules): BackupGap {
  const reasons: string[] = [
    rules.targetSdk === undefined
      ? "targetSdkVersion not in the manifest"
      : `targetSdkVersion ${String(rules.targetSdk)}`,
    rules.allowBackup === undefined ? "allowBackup not in the manifest" : `allowBackup ${String(rules.allowBackup)}`,
    rules.dataExtractionRules ? "dataExtractionRules present" : "dataExtractionRules absent",
    rules.fullBackupContent ? "fullBackupContent present" : "fullBackupContent absent",
  ];
  const gap =
    rules.targetSdk !== undefined &&
    rules.targetSdk >= RULES_API_LEVEL &&
    rules.allowBackup === false &&
    !rules.dataExtractionRules &&
    !rules.fullBackupContent;
  return { gap, reasons };
}
