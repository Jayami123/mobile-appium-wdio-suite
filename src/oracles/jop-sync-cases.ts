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
    "DEFERRED. Notes half observed: probe round 6 run 46239190305 (offline note not on the server; visible 11.9 s after reconnect). " +
    "Binary half unproven: probe round 8 run 46240633357 reached the system picker (Show roots, Downloads, the pushed file listed) " +
    "but created no attachment note with that file; the three resources on the server are Welcome images with no SHA-256 match.",
  "P3-JOP-SYNC-002":
    "DEFERRED. CI runs 3 to 6 (46673604089, 46676856963, 46680534971, 46683580856) gave no valid cut-proof: no sync was seen after " +
    "restore within the wait and the cause is unconfirmed. Run 6 held the PUT but the cut-proof showed held=false and the PUT reached " +
    "the server 100 ms after the drop. The spec is kept as tests/lane4-jop-offline-sync-conflicts/cut-restore.deferred.ts and is not run.",
  "P3-JOP-SYNC-003":
    "DEFERRED. Probe round 10 run 46245067051: an 8 KB note synced in 4.3 s (sync started 09:01:18, finished 09:01:22 UTC) with " +
    "the full body on the server and one note item. The gsm profile was not shown to apply (the adb command output and the " +
    "network status were not recorded), so no throttle is observed and no throttle spec is claimed.",
  "P3-JOP-SYNC-004":
    "DEFERRED. Not settled. Probe round 9 run 46243824307: the server copy was changed (PUT 204, marker present) and the sync " +
    "finished, but the device edit was never applied (test bug: the existing-note editor has one EditText, the body is a WebView). " +
    "Probe round 10 run 46245067051 did not reach this gate ('J is not defined', a probe variable bug). No conflict presentation " +
    "has been observed on this image.",
  "P3-JOP-SYNC-005":
    "DEFERRED. Not run in any probe round: no observation of a note that references an absent resource, and no binary-conflict run.",
  "P3-JOP-SYNC-006":
    "DEFERRED. Probe round 9 run 46243824307: the server DELETE returned 204; after the sync the title and the local edit were " +
    "absent from the screen and no note remained on the server. The device edit was never applied (same editor test bug), so " +
    "whether local work is lost is not answered. Probe round 10 run 46245067051 did not reach this gate ('Q is not defined').",
  "P3-JOP-SYNC-007":
    "DEFERRED. Proxy path proven: probe round 4 run 46230075844 (200 through 10.0.2.2:18080 with and without a Host rewrite; " +
    "injected 503 and 429 recorded by the proxy). Real-app effect not observed: probe round 6 run 46239190305 stopped at navigation " +
    "before the proxy was used (test bug), and round 7 run 46239870325 stopped at cold start (test bug).",
  "P3-JOP-SYNC-008":
    "DEFERRED. Probe round 10 run 46245067051: B1 and B2 were created and B1's title edit synced, one note item each. The delete " +
    "step found no reachable delete control on the note (no More options entry), so deletion and reappearance are not exercised.",
  "P3-JOP-SYNC-009":
    "Settled by the spec tests/lane4-jop-offline-sync-conflicts/doze.spec.ts (its fragment decides pass or fail). Probe evidence: " +
    "round 1 run 46195137450 (enable deep, then force-idle gives IDLE); round 10 run 46245067051 (IDLE during force-idle; the queued " +
    "note landed on the server 7.36 s after the app was relaunched).",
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

/** The cut-proof written by the SYNC-002 spec: the cut must have hit a held upload before any upload completed. */
export interface CutProof {
  readonly held: boolean;
  readonly heldAt: string | null;
  readonly cutStart: string | null;
  readonly firstMdPutCompletedBeforeCut: boolean;
}

/** True only when the proof shows the note upload was held before the cut and no note upload completed before it. */
export function cutProofHolds(proof: unknown): proof is CutProof {
  if (typeof proof !== "object" || proof === null) return false;
  const p = proof as Record<string, unknown>;
  return (
    p.held === true &&
    p.firstMdPutCompletedBeforeCut === false &&
    typeof p.heldAt === "string" &&
    typeof p.cutStart === "string" &&
    p.heldAt < p.cutStart
  );
}

/**
 * SYNC-002 may be emitted as pass only when the cut-proof shows the cut hit a held upload. Otherwise the emit step fails
 * closed: a pass without proof is never written to verdicts.json.
 */
export function guardSync002Pass(fragments: readonly CaseFragment[], proof: unknown): void {
  const f = fragments.find((x) => x.caseId === "P3-JOP-SYNC-002");
  if (f === undefined || f.verdict !== "pass") return;
  if (!cutProofHolds(proof)) {
    throw new Error("precondition: SYNC-002 cannot pass: the cut-proof does not show the cut hit a held upload");
  }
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
