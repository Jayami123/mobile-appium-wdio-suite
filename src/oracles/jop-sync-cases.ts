import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deferredVerdict, failVerdict, passVerdict, type LaneVerdict } from "./jop-sync-verdicts.js";

/**
 * Lane 4 case catalogue and verdict assembly. Every case has exactly one verdict in verdicts.json:
 *  - a case spec that ran writes a fragment (pass or fail, with the run's evidence) into the fragments folder;
 *  - a case with no fragment is DEFERRED, and its row carries the probe evidence that settled it as unsettled.
 * A fragment that does not validate fails the emit step (fail closed). No row is ever written without evidence.
 */

export const CASE_IDS = [
  "P3-JOP-SYNC-001",
  "P3-JOP-SYNC-002",
  "P3-JOP-SYNC-003",
  "P3-JOP-SYNC-004",
  "P3-JOP-SYNC-005",
  "P3-JOP-SYNC-006",
  "P3-JOP-SYNC-007",
  "P3-JOP-SYNC-008",
  "P3-JOP-SYNC-009",
] as const;

export type CaseId = (typeof CASE_IDS)[number];

export interface CaseFragment {
  readonly caseId: CaseId;
  readonly verdict: "pass" | "fail";
  readonly evidence: string;
}

/**
 * Probe evidence for each case that no spec settles. Run ids are the Lane 4 probe runs on PR #4 (artifacts
 * p3-lane4-probe-round<N>-<run id>). Each reason states what was observed and what is still unproven.
 */
export const CASE_DEFERRED_EVIDENCE: Readonly<Record<CaseId, string>> = {
  "P3-JOP-SYNC-001":
    "DEFERRED. Notes half observed: round 6 run 46239190305 (offline note not on the server; visible 11.9 s after reconnect). " +
    "Binary half not proven: round 8 run 46240633357 reached the system picker (Show roots, Downloads, the pushed file listed) " +
    "but created no attachment note with that file; the three resources on the server are Welcome images with no SHA-256 match.",
  "P3-JOP-SYNC-002":
    "Settled by the spec in tests/lane4-jop-offline-sync-conflicts/cut-restore.spec.ts; see its fragment.",
  "P3-JOP-SYNC-003":
    "DEFERRED. Throttle observed in probe round 10 run RUN10_ID only as far as the notes record; see the round 10 ledger row.",
  "P3-JOP-SYNC-004":
    "DEFERRED. Conflict (G4) not settled: round 9 run 46243824307 PUT the server copy (204, marker present) and synced (finished), " +
    "but the device edit was never applied (test bug: the editor has one EditText for an existing note, so the body edit was " +
    "skipped). Round 10 run RUN10_ID retried with a title edit; no conflict presentation has been observed on this image.",
  "P3-JOP-SYNC-005":
    "DEFERRED. Not run in any probe round: no observation of a note that references an absent resource, and no binary-conflict run.",
  "P3-JOP-SYNC-006":
    "DEFERRED. Round 9 run 46243824307: the server DELETE returned 204; afterwards the title and the local edit were absent " +
    "from the screen and no server type_ 1 note remained. The device edit was never applied (same editor test bug), so the " +
    "data-loss question is not answered. Round 10 run RUN10_ID retried with a title edit.",
  "P3-JOP-SYNC-007":
    "DEFERRED. Proxy path proven: round 4 run 46230075844 (200 through 10.0.2.2:18080 with and without a Host rewrite; injected " +
    "503 and 429 recorded by the proxy). Real-app effect not observed: round 6 run 46239190305 stopped at navigation before the " +
    "proxy was used (test bug), and round 7 run 46239870325 stopped at cold start (test bug).",
  "P3-JOP-SYNC-008":
    "DEFERRED. Offline batch (create, create, edit, delete) in probe round 10 run RUN10_ID only as far as the notes record; " +
    "see the round 10 ledger row.",
  "P3-JOP-SYNC-009":
    "DEFERRED. Deep idle proven on this image: round 1 run 46195137450 (enable deep, then force-idle gives IDLE). Queued-note " +
    "recovery after idle: round 10 run RUN10_ID only as far as the notes record.",
};

export function isCaseId(value: string): value is CaseId {
  return (CASE_IDS as readonly string[]).includes(value);
}

/** Validates one fragment file's parsed content. Throws on anything outside the contract (fail closed). */
export function validateFragment(value: unknown): CaseFragment {
  if (typeof value !== "object" || value === null) throw new Error("fragment: not an object");
  const { caseId, verdict, evidence } = value as Record<string, unknown>;
  if (typeof caseId !== "string" || !isCaseId(caseId)) throw new Error("fragment: caseId is not a Lane 4 case");
  if (verdict !== "pass" && verdict !== "fail") throw new Error(`fragment ${caseId}: verdict must be pass or fail`);
  if (typeof evidence !== "string" || evidence.trim() === "")
    throw new Error(`fragment ${caseId}: evidence is required`);
  return { caseId, verdict, evidence };
}

export function writeFragment(dir: string, fragment: CaseFragment): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${fragment.caseId}.json`), `${JSON.stringify(fragment, null, 2)}\n`, "utf8");
}

/** Reads and validates every fragment in the folder. A bad file throws; nothing is skipped silently. */
export function readFragments(dir: string): CaseFragment[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  return names.map((n) => validateFragment(JSON.parse(readFileSync(join(dir, n), "utf8")) as unknown));
}

/** One verdict per case, in catalogue order. A fragment wins; otherwise the case is deferred with its probe evidence. */
export function buildVerdicts(fragments: readonly CaseFragment[]): LaneVerdict[] {
  const byCase = new Map<CaseId, CaseFragment>();
  for (const f of fragments) {
    if (byCase.has(f.caseId)) throw new Error(`buildVerdicts: two fragments for ${f.caseId}`);
    byCase.set(f.caseId, f);
  }
  return CASE_IDS.map((id) => {
    const f = byCase.get(id);
    if (f === undefined) return deferredVerdict(id, CASE_DEFERRED_EVIDENCE[id]);
    return f.verdict === "pass" ? passVerdict(id, f.evidence) : failVerdict(id, f.evidence);
  });
}
