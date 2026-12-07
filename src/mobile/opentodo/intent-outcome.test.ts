import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseSenderOutcomes, refusalVerdict } from "./intent-outcome.js";

const line = (result: string): string =>
  `05-12 10:00:00.000  2000  2000 I P3FIX  : outcome kind=broadcast target=app.opentodo.PushReceiver action=org.unifiedpush.android.connector.MESSAGE result=${result} uid=10234 value_len=4`;

void describe("intent sender outcomes", () => {
  void it("parses one outcome per P3FIX line and ignores other tags", () => {
    const other = "I OtherTag : outcome kind=broadcast target=x action=y result=sent uid=1 value_len=0";
    const found = parseSenderOutcomes([line("sent"), other, "x"].join("\n"));
    assert.equal(found.length, 1);
    const first = found[0];
    assert.ok(first !== undefined);
    assert.equal(first.result, "sent");
    assert.equal(first.uid, 10234);
    assert.equal(first.valueLength, 4);
  });

  void it("reads a null action as the empty string", () => {
    const text =
      "P3FIX outcome kind=activity target=app.opentodo.AlarmActivity action=null result=security uid=10234 value_len=0";
    const [outcome] = parseSenderOutcomes(text);
    assert.equal(outcome?.action, "");
  });

  void it("grades a refused call as protected, and a sent call with no effect as protected", () => {
    const [sent] = parseSenderOutcomes(line("sent"));
    const [denied] = parseSenderOutcomes(line("security"));
    assert.equal(refusalVerdict(denied, false), "protected");
    assert.equal(refusalVerdict(sent, false), "protected");
    assert.equal(refusalVerdict(sent, true), "effect");
  });

  void it("never grades a missing or errored outcome as a pass", () => {
    assert.equal(refusalVerdict(undefined, false), "unknown");
    const [err] = parseSenderOutcomes(line("error:IllegalStateException"));
    assert.equal(refusalVerdict(err, false), "unknown");
  });
});
