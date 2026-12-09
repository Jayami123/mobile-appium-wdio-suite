import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { laneFromArgv, parseLane } from "../lane.js";

/** D1: the lane-1 and lane-2 suite names are not in lane.ts, so `P3_LANE=artefact` decides the lane. */
void describe("artefact case suites resolve their lane from P3_LANE", () => {
  const suites = [
    "af-l1-file-pdf",
    "af-l1-file-docx",
    "af-l1-file-xlsx",
    "af-l1-file-pptx",
    "af-l1-file-routes-a",
    "af-l1-file-routes-b",
    "af-l1-file-big",
    "af-l1-state",
    "af-l1-race",
    "af-l1-kill",
    "af-l1-smoke",
    "af-l2-masvs1",
    "af-l2-masvs2",
    "af-l2-net",
    "af-l2-race",
    "af-l2-a11y-names",
    "af-l2-a11y-targets",
    "af-l3-pdfact",
    "af-l3-backup",
    "af-l3-leak",
    "af-l4-leak002",
    "af-l4-intent",
    "af-l4-office",
    "af-l4-pdfjs-pre",
    "af-l4-pdfjs-a",
    "af-l4-pdfjs-c",
    "af-l4-redos-outline",
    "af-l4-redos-title",
    "af-l4-redos-control",
  ];

  void it("gives no lane from argv for these suite names, and artefact from P3_LANE", () => {
    for (const suite of suites) {
      const argv = ["node", "wdio", "run", "wdio.conf.ts", "--suite", suite];
      const lane = laneFromArgv(argv) ?? parseLane("artefact");
      assert.equal(laneFromArgv(argv), undefined, suite);
      assert.equal(lane, "artefact", suite);
    }
  });

  void it("keeps the smoke suite `af` on its own mapping", () => {
    assert.equal(laneFromArgv(["--suite", "af"]), "artefact");
  });

  void it("has every lane-1 suite defined in wdio.conf.ts (the file is read as text; it imports the runner)", () => {
    const conf = readFileSync(join(process.cwd(), "wdio.conf.ts"), "utf8");
    for (const suite of suites) assert.match(conf, new RegExp(`"${suite}":`), suite);
  });
});
