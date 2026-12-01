/**
 * Lane 4: writes artifacts/lane4-jop-offline-sync-conflicts/verdicts.json from the case fragments the specs wrote. Every
 * Lane 4 case gets exactly one row: a spec's pass or fail, or a deferred row with its probe evidence. SYNC-002 may be a pass
 * only when its cut-proof shows the cut hit a held upload. A bad fragment or a missing proof fails this script (fail closed).
 * Run by scripts/ci/run-lane4-jop-offline-sync-conflicts.sh after the specs.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildVerdicts, guardSync002Pass, readFragments } from "../src/oracles/jop-sync-cases.js";
import { writeVerdicts } from "../src/oracles/jop-sync-verdicts.js";

const dir = join(process.cwd(), "artifacts", "lane4-jop-offline-sync-conflicts");
const fragments = readFragments(join(dir, "fragments"));
const proofFile = join(dir, "cut-restore", "cut-proof.json");
const proof: unknown = existsSync(proofFile) ? (JSON.parse(readFileSync(proofFile, "utf8")) as unknown) : undefined;
guardSync002Pass(fragments, proof);
const verdicts = buildVerdicts(fragments);
writeVerdicts(join(dir, "verdicts.json"), verdicts);
const counts = verdicts.reduce<Record<string, number>>((acc, v) => {
  acc[v.kind] = (acc[v.kind] ?? 0) + 1;
  return acc;
}, {});
process.stdout.write(`lane4 verdicts: ${JSON.stringify(counts)}\n`);
