/**
 * Lane 4 title and id helpers. Every note the lane creates has a title "l4-<case>-<hex>", so server and SQLite
 * assertions filter on the case's own marker and never on the whole root.
 */

const LANE_PREFIX = "l4";

export function laneTitle(caseId: string, hex: string): string {
  if (!/^[a-z0-9]{1,12}$/.test(caseId)) throw new Error("laneTitle: case id must be lowercase letters and digits");
  if (!/^[0-9a-f]{6,16}$/.test(hex)) throw new Error("laneTitle: hex must be 6 to 16 lowercase hex digits");
  return `${LANE_PREFIX}-${caseId}-${hex}`;
}

export function laneBodyMarker(caseId: string, hex: string): string {
  return `${LANE_PREFIX} body ${caseId} ${hex}`;
}

export function isLaneTitle(title: string): boolean {
  return /^l4-[a-z0-9]{1,12}-[0-9a-f]{6,16}$/.test(title);
}

export function laneTitlePrefix(): string {
  return `${LANE_PREFIX}-`;
}
