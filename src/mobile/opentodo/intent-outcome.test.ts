import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { denialLines, dispatchLines, parseSenderOutcomes, refusalVerdict } from "./intent-outcome.js";

const line = (result: string, action = "org.unifiedpush.android.connector.MESSAGE"): string =>
  `05-12 10:00:00.000  2000  2000 I P3FIX  : outcome kind=broadcast target=app.opentodo.PushReceiver action=${action} result=${result} uid=10234 value_len=4`;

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

  void it("reads an empty action (a broadcast with no action) as the empty string", () => {
    const text =
      "P3FIX outcome kind=broadcast target=app.opentodo.AlarmReceiver action= result=sent uid=10234 value_len=0";
    const [outcome] = parseSenderOutcomes(text);
    assert.ok(outcome !== undefined);
    assert.equal(outcome.action, "");
    assert.equal(outcome.result, "sent");
  });

  void it("reads the action of an activity start", () => {
    const text =
      "P3FIX outcome kind=activity target=app.opentodo.AlarmActivity action=android.intent.action.MAIN result=security uid=10234 value_len=0";
    assert.equal(parseSenderOutcomes(text)[0]?.result, "security");
  });

  void it("grades a refused call as refused, a sent call with an effect as effect, and a sent call with nothing as no-effect", () => {
    const [sent] = parseSenderOutcomes(line("sent"));
    const [denied] = parseSenderOutcomes(line("security"));
    assert.equal(refusalVerdict(denied, false, false), "refused");
    assert.equal(refusalVerdict(sent, true, false), "effect");
    assert.equal(refusalVerdict(sent, false, false), "no-effect");
    assert.equal(refusalVerdict(sent, false, true), "refused");
  });

  void it("never grades a missing or errored outcome as a pass", () => {
    assert.equal(refusalVerdict(undefined, false, false), "unknown");
    const [err] = parseSenderOutcomes(line("error:IllegalStateException"));
    assert.equal(refusalVerdict(err, false, false), "unknown");
  });

  void it("finds the denial and dispatch lines of one component", () => {
    const logcat = [
      "I ActivityTaskManager: START u0 {cmp=app.opentodo/.AlarmActivity}",
      "W ActivityManager: Permission Denial: starting app.opentodo.AlarmActivity not exported from uid 10234",
      "I BroadcastQueue: Delivering to app.opentodo.PushReceiver",
      "unrelated line",
    ].join("\n");
    assert.equal(denialLines(logcat, "AlarmActivity").length, 1);
    assert.equal(dispatchLines(logcat, "PushReceiver").length, 1);
  });
});
