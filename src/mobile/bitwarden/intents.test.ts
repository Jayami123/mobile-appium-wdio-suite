import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { fatalCrashes, hostileIntents } from "./intents.js";

void describe("intents", () => {
  void it("targets the component and keeps the fake values out of any real scheme data", () => {
    const list = hostileIntents("com.x8bit.bitwarden", "com.x8bit.bitwarden.MainActivity");
    assert.equal(list.length, 6);
    for (const i of list) assert.ok(i.args.includes("com.x8bit.bitwarden/com.x8bit.bitwarden.MainActivity"), i.name);
    assert.ok(list.some((i) => i.args.some((a) => a.startsWith("bitwarden://sso-callback"))));
    assert.ok(list.some((i) => i.args.some((a) => a.length > 39_000)));
  });
  void it("finds a fatal exception only for the package, and an ANR", () => {
    const log = [
      "12-06 10:00:00.000 E/AndroidRuntime( 1): FATAL EXCEPTION: main",
      "12-06 10:00:00.001 E/AndroidRuntime( 1): Process: com.x8bit.bitwarden, PID: 1",
      "12-06 10:00:01.000 E/AndroidRuntime( 2): FATAL EXCEPTION: main",
      "12-06 10:00:01.001 E/AndroidRuntime( 2): Process: com.other, PID: 2",
      "12-06 10:00:02.000 E/ActivityManager( 3): ANR in com.x8bit.bitwarden (x)",
    ].join("\n");
    assert.equal(fatalCrashes(log, "com.x8bit.bitwarden").length, 2);
    assert.equal(fatalCrashes("", "com.x8bit.bitwarden").length, 0);
  });
});
