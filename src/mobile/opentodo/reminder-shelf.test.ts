import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { reminderRecords, type ReminderRecord } from "./reminder-shelf.js";

const dump = [
  "NotificationRecord(0x01: pkg=app.opentodo user=UserHandle{0} id=1 tag=null visibility=PRIVATE importance=4)",
  "  android.title=String (Normal sentinel)",
  "  publicVersion=Notification(android.title=String (Reminder))",
  "  publicNotification=",
  "    extras={",
  "      android.title=String (Reminder)",
  "NotificationRecord(0x02: pkg=app.opentodo user=UserHandle{0} id=2 visibility=PUBLIC importance=4)",
  "  android.title=String (Urgent sentinel)",
  "  publicVersion=Notification(android.title=String (Reminder))",
  "  publicNotification=",
  "    extras={",
  "      android.title=String (Reminder)",
  "NotificationRecord(0x03: pkg=com.example other)",
  "  android.title=String (Other)",
].join("\n");

void describe("reminder shelf records", () => {
  void it("reads only the package's records, with their public versions", () => {
    const [first, second] = reminderRecords(dump, "app.opentodo") as [ReminderRecord, ReminderRecord];
    assert.equal(first.hasPublicVersion, true);
    assert.equal(first.publicTitle, "Reminder");
    // The private title comes before the public block; the lock-screen text must not carry it.
    assert.equal(first.text.includes("Normal sentinel"), true);
    assert.equal(first.publicText.includes("sentinel"), false);
    assert.equal(first.visibility, "PRIVATE");
    assert.equal(second.visibility, "PUBLIC");
    assert.ok(second.text.includes("Urgent sentinel"));
    assert.equal(reminderRecords(dump, "app.opentodo").length, 2);
  });

  void it("reports no public version when the dump has none", () => {
    const [only] = reminderRecords(
      "NotificationRecord(0x09: pkg=app.opentodo)\n  android.title=String (A)",
      "app.opentodo",
    ) as [ReminderRecord];
    assert.equal(only.hasPublicVersion, false);
    assert.equal(only.publicTitle, undefined);
  });
});
