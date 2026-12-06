import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { scanViewIntents } from "./link-intents.js";

const START = (extra: string): string =>
  `12-06 10:00:00.000  500  600 I ActivityTaskManager: START u0 {${extra} cmp=x/.Y} from uid 10100`;

void describe("scanViewIntents", () => {
  void it("counts VIEW intents for the named schemes and reports only the scheme", () => {
    const log = [
      START("act=android.intent.action.VIEW dat=javascript:alert(1)"),
      START("act=android.intent.action.VIEW dat=https://example.org/a"),
      START("act=android.intent.action.MAIN cat=[android.intent.category.LAUNCHER]"),
      START("act=android.intent.action.VIEW dat=file:///data/x"),
    ].join("\n");
    const scan = scanViewIntents(log, ["javascript", "file", "intent", "data", "opentodo"]);
    assert.equal(scan.startLogSeen, true);
    assert.deepEqual(scan.viewIntents, ["VIEW javascript:", "VIEW file:"]);
  });

  void it("a log with no START line cannot show that nothing started", () => {
    const scan = scanViewIntents("12-06 10:00:00.000 I Other: hello", ["javascript"]);
    assert.equal(scan.startLogSeen, false);
    assert.deepEqual(scan.viewIntents, []);
  });
});
