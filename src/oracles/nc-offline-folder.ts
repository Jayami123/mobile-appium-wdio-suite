/**
 * Lane 1 (nc-offline-sync) isolation helpers. Every server folder the lane creates is named lane1-<case>-<hex>, and the
 * name is pattern-checked before any WebDAV write or delete. Lowercase letters, digits and hyphens only, so the name is
 * safe in a URL and a SQL literal. Lane-named on purpose: the sibling lane keeps its own copy (Lane 9 may dedupe).
 */
import { randomBytes } from "node:crypto";

export const LANE1_FOLDER_PREFIX = "lane1-";
const CASE_TOKEN = "[a-z0-9]+(?:-[a-z0-9]+)*";
const LANE1_FOLDER_PATTERN = new RegExp(`^lane1-${CASE_TOKEN}-[0-9a-f]{8,16}$`);

/** A lane folder name for one case and one random suffix. Throws on a case id that would not pass the pattern. */
export function laneFolderName(caseToken: string, hex: string): string {
  const name = `${LANE1_FOLDER_PREFIX}${caseToken}-${hex}`;
  if (!isLaneFolderName(name)) throw new Error("laneFolderName: the case token or suffix is not allowed");
  return name;
}

/** A fresh lane folder name for one case. The random source is injectable for tests. */
export function newLaneFolderName(caseToken: string, random: (n: number) => Buffer = randomBytes): string {
  return laneFolderName(caseToken, random(6).toString("hex"));
}

export function isLaneFolderName(name: string): boolean {
  return LANE1_FOLDER_PATTERN.test(name);
}

export function assertLaneFolder(name: string): void {
  if (!isLaneFolderName(name)) throw new Error("assertLaneFolder: not a lane1 isolation folder name");
}

/** The leftover-name sweep: only lane1 names are ever deleted by the final sweep. */
export function laneFoldersToSweep(names: readonly string[]): string[] {
  return names.filter((n) => n.startsWith(LANE1_FOLDER_PREFIX) && isLaneFolderName(n));
}
