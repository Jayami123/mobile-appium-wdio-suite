import type { AuditItem } from "./audit.js";

/**
 * The gate of P3-AF-A11Y-001 and A11Y-002 (docs/plans/2026-12-06-p3-af-lane2.md, D16): a screen fails on any unnamed interactive node or any named target below
 * 48 dp, EXCEPT entries on an allowlist where each entry names a filed finding. An allowlist entry that no longer matches anything is STALE and fails too, so the
 * list cannot outlive the defect it records (the same inversion as `expectDefect`). Matching is exact: by bounds for an unnamed node, by name for a small target.
 */
export type AllowKind = "unnamed" | "small";

export interface AllowEntry {
  readonly screen: string;
  readonly kind: AllowKind;
  /** The finding id the entry belongs to (for example `P3-AF-BUG-003`); an entry without one is refused. */
  readonly finding: string;
  /** For `unnamed`: the node's bounds. For `small`: the node's merged name. */
  readonly match: string;
}

export interface GateResult {
  /** Items that fail and are not allowed. */
  readonly failures: readonly AuditItem[];
  /** Allowed items that were seen (the known findings, still reproducing). */
  readonly allowed: readonly AuditItem[];
  /** Allowlist entries for this screen and kind that matched nothing: the defect is gone, remove the entry. */
  readonly stale: readonly AllowEntry[];
}

export function gate(
  screen: string,
  kind: AllowKind,
  items: readonly AuditItem[],
  allowlist: readonly AllowEntry[],
): GateResult {
  for (const entry of allowlist) {
    if (!/^P3-AF-BUG-\d+$/.test(entry.finding))
      throw new Error(`a11y gate: allowlist entry ${entry.match} names no filed finding`);
  }
  const mine = allowlist.filter((e) => e.screen === screen && e.kind === kind);
  const key = (i: AuditItem): string => (kind === "unnamed" ? i.bounds : i.name);
  const failures: AuditItem[] = [];
  const allowed: AuditItem[] = [];
  const hit = new Set<AllowEntry>();
  for (const item of items) {
    const entry = mine.find((e) => e.match === key(item));
    if (entry === undefined) failures.push(item);
    else {
      allowed.push(item);
      hit.add(entry);
    }
  }
  return { failures, allowed, stale: mine.filter((e) => !hit.has(e)) };
}
