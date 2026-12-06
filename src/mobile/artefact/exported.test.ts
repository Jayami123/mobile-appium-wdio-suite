import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { oversizedFromFile, mistypedStarts, oversizedStart, plainStart, startOutcome } from "./exported.js";

void describe("hostile intent builders", () => {
  void it("builds am start -n commands only, with the extras asked", () => {
    assert.equal(plainStart("a.b", ".C").command, "am start -W -n a.b/.C");
    assert.equal(
      plainStart("a.b", "x.C", "android.intent.action.SEND").command,
      "am start -W -n a.b/x.C -a android.intent.action.SEND",
    );
    assert.equal(oversizedStart("a.b", ".C", "k.k", 4).command, "am start -W -n a.b/.C --es k.k aaaa");
    assert.deepEqual(
      mistypedStarts("a.b", ".C", "android.intent.extra.STREAM").map((i) => i.command.split("--")[1]?.split(" ")[0]),
      ["ei", "es", "ez", "esa"],
    );
  });

  void it("refuses a component, key or size outside the safe set, and never builds a broadcast", () => {
    assert.throws(() => plainStart("a.b; reboot", ".C"));
    assert.throws(() => oversizedStart("a.b", ".C", "k k", 4));
    assert.throws(() => oversizedStart("a.b", ".C", "k", 512 * 1024 + 1));
    assert.throws(() => oversizedStart("a.b", ".C", "k", 0));
    assert.throws(() => mistypedStarts("a.b", ".C", "k;x"));
    for (const i of [plainStart("a.b", ".C"), oversizedStart("a.b", ".C", "k", 3), ...mistypedStarts("a.b", ".C", "k")])
      assert.doesNotMatch(i.command, /broadcast/);
  });

  void it("classifies what am printed", () => {
    assert.equal(startOutcome("Starting: Intent { cmp=a.b/.C }\nStatus: ok\nComplete"), "started");
    assert.equal(startOutcome("Error type 3\nError: Activity class {a.b/.C} does not exist."), "refused");
    assert.equal(startOutcome("java.lang.SecurityException: Permission Denial"), "refused");
    assert.equal(startOutcome("/system/bin/sh: Argument list too long"), "sender-failure");
    assert.equal(startOutcome(""), "sender-failure");
  });
});

void describe("oversizedFromFile", () => {
  void it("builds a sh -c command that reads the extra from a p3af file, within the limits", () => {
    const i = oversizedFromFile(
      "a.b",
      ".C",
      "k.k",
      "/data/local/tmp/p3af-big.txt",
      100_000,
      "android.intent.action.SEND",
    );
    assert.equal(
      i.command,
      `sh -c 'am start -W -n a.b/.C -a android.intent.action.SEND --es k.k "$(cat /data/local/tmp/p3af-big.txt)"'`,
    );
    assert.throws(() => oversizedFromFile("a.b", ".C", "k", "/sdcard/x", 10));
    assert.throws(() => oversizedFromFile("a.b", ".C", "k", "/data/local/tmp/p3af-x", 120_001));
    assert.throws(() => oversizedFromFile("a.b", ".C", "k;", "/data/local/tmp/p3af-x", 5));
  });
});
