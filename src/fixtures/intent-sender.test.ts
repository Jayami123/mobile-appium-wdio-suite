import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildSenderCommand, parseSenderLog, shQuote, startFailure, validateShape } from "./intent-sender.js";

void describe("startFailure", () => {
  void it("is undefined when the activity started", () => {
    assert.equal(startFailure("Starting: Intent { cmp=com.p3probe.sender/.X }\nStatus: ok\nActivity: x\n"), undefined);
  });

  void it("names the first line of a missing class or package, and says so when there is no output", () => {
    assert.equal(
      startFailure("Error type 3\nError: Activity class {com.p3probe.sender/com.p3fixture.X} does not exist.\n"),
      "Error type 3",
    );
    assert.equal(startFailure("   \n"), "no output");
  });
});

const SENDER = "com.p3probe.sender";
const TARGET = "com.x8bit.bitwarden/.MainActivity";

void describe("shQuote", () => {
  void it("wraps a plain value in single quotes", () => {
    assert.equal(shQuote("p3bw-forged"), "'p3bw-forged'");
  });
  void it("escapes embedded single quotes so the device shell sees one word", () => {
    assert.equal(shQuote("it's"), `'it'\\''s'`);
  });
});

void describe("buildSenderCommand", () => {
  void it("starts the sender with the target, the action and the data as quoted extras", () => {
    const command = buildSenderCommand(SENDER, {
      component: TARGET,
      action: "android.intent.action.VIEW",
      data: "bitwarden://sso-callback?code=p3bw-forged&state=p3bw",
    });
    assert.equal(
      command,
      "am start -W -n 'com.p3probe.sender/com.p3fixture.IntentSenderActivity' --es p3.component '" +
        TARGET +
        "' --es p3.action 'android.intent.action.VIEW' --es p3.data 'bitwarden://sso-callback?code=p3bw-forged&state=p3bw'",
    );
  });

  void it("numbers extras from zero and sends key and value as a pair", () => {
    const command = buildSenderCommand(SENDER, {
      component: TARGET,
      extras: [
        { key: "notificationData", value: "p3bw-user" },
        { key: "autofill-save-item-data", value: "p3bw-save" },
      ],
    });
    assert.ok(command.includes("--es p3.k0 'notificationData' --es p3.v0 'p3bw-user'"));
    assert.ok(command.includes("--es p3.k1 'autofill-save-item-data' --es p3.v1 'p3bw-save'"));
  });

  void it("adds the result flag only when asked", () => {
    assert.ok(!buildSenderCommand(SENDER, { component: TARGET }).includes("p3.result"));
    assert.ok(buildSenderCommand(SENDER, { component: TARGET, forResult: true }).includes("--es p3.result 1"));
  });

  void it("accepts the short form pkg/.Class and the fully qualified form pkg/pkg.Class", () => {
    assert.doesNotThrow(() => buildSenderCommand(SENDER, { component: "com.x8bit.bitwarden/.MainActivity" }));
    assert.doesNotThrow(() =>
      buildSenderCommand(SENDER, { component: "com.x8bit.bitwarden/com.x8bit.bitwarden.MainActivity" }),
    );
  });

  void it("refuses a bare class name with no package, and a component with spaces", () => {
    assert.throws(
      () => buildSenderCommand(SENDER, { component: "com.x8bit.bitwarden.MainActivity" }),
      /component must look like/,
    );
    assert.throws(
      () => buildSenderCommand(SENDER, { component: "com.x8bit.bitwarden/ .MainActivity" }),
      /component must look like/,
    );
  });

  void it("refuses a bad component, action, data, key or value length", () => {
    assert.throws(() => buildSenderCommand(SENDER, { component: "not a component" }), /component must look like/);
    assert.throws(
      () => buildSenderCommand(SENDER, { component: TARGET, action: "VIEW; rm" }),
      /action has characters outside/,
    );
    assert.throws(() => buildSenderCommand(SENDER, { component: TARGET, data: "" }), /data length/);
    assert.throws(() => buildSenderCommand(SENDER, { component: TARGET, data: "x".repeat(2049) }), /data length/);
    assert.throws(
      () => buildSenderCommand(SENDER, { component: TARGET, extras: [{ key: "bad key", value: "v" }] }),
      /key is not a valid name/,
    );
    assert.throws(
      () => buildSenderCommand(SENDER, { component: TARGET, extras: [{ key: "k", value: "v".repeat(4097) }] }),
      /value is too long/,
    );
  });

  void it("refuses more than eight extras and a bad sender package", () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ key: `k${String(i)}`, value: "v" }));
    assert.throws(() => buildSenderCommand(SENDER, { component: TARGET, extras: nine }), /at most 8/);
    assert.throws(() => buildSenderCommand("Not A Package", { component: TARGET }), /bad package id/);
  });

  void it("quotes a value that holds a shell metacharacter as one word", () => {
    const command = buildSenderCommand(SENDER, { component: TARGET, extras: [{ key: "k", value: "a';id;'b" }] });
    assert.ok(command.includes(`--es p3.v0 'a'\\'';id;'\\''b'`));
  });
});

void describe("parseSenderLog", () => {
  const LINES = [
    "I P3FIX: sender uid=10234 component=com.x8bit.bitwarden/.MainActivity action=android.intent.action.VIEW data_scheme=bitwarden data_len=52 extras=notificationData,autofill-save-item-data lengths=8,9",
    "I P3FIX: sender outcome=started",
    "I P3FIX: sender result code=0 data=false",
  ];

  void it("reads the uid, the target, the key names and lengths, the outcome and the result", () => {
    const report = parseSenderLog(LINES.join("\n"));
    assert.equal(report.uid, 10234);
    assert.equal(report.component, "com.x8bit.bitwarden/.MainActivity");
    assert.deepEqual(report.extraKeys, ["notificationData", "autofill-save-item-data"]);
    assert.deepEqual(report.extraLengths, [8, 9]);
    assert.equal(report.outcome, "started");
    assert.deepEqual(report.result, { code: 0, data: false });
  });

  void it("reads an exception outcome and an empty extras list", () => {
    const report = parseSenderLog(
      "I P3FIX: sender uid=10234 component=a.b/.C action=none data_scheme=none data_len=0 extras= lengths=\n" +
        "I P3FIX: sender outcome=ActivityNotFoundException\n",
    );
    assert.deepEqual(report.extraKeys, []);
    assert.deepEqual(report.extraLengths, []);
    assert.equal(report.outcome, "ActivityNotFoundException");
    assert.equal(report.result, undefined);
  });

  void it("ignores other tags and unknown outcome words, and returns nothing for an empty log", () => {
    const report = parseSenderLog("I OTHER: sender outcome=started\nI P3FIX: sender outcome=weird\n");
    assert.equal(report.outcome, undefined);
    assert.deepEqual(parseSenderLog(""), { extraKeys: [], extraLengths: [] });
  });
});

void describe("typed shapes", () => {
  void it("builds the passwordless shape with its two fields", () => {
    const command = buildSenderCommand(SENDER, {
      component: TARGET,
      shape: { name: "passwordless", fields: ["p3bw-request", "p3bw-user"] },
    });
    assert.ok(command.includes("--es p3.shape 'passwordless' --es p3.f0 'p3bw-request' --es p3.f1 'p3bw-user'"));
  });

  void it("refuses a wrong field count, an unknown shape and an unknown enum name", () => {
    assert.throws(() => {
      validateShape({ name: "passwordless", fields: ["a"] });
    }, /needs 2 fields/);
    assert.throws(() => {
      validateShape({ name: "other" as "passwordless", fields: ["a", "b"] });
    }, /unknown shape/);
    assert.throws(() => {
      validateShape({ name: "selection", fields: ["NOPE", "LOGIN", ""] });
    }, /framework is not a Bitwarden name/);
    assert.throws(() => {
      validateShape({ name: "selection", fields: ["AUTOFILL", "PASSPORT", ""] });
    }, /type is not a Bitwarden name/);
  });

  void it("accepts an empty optional field and a valid selection", () => {
    assert.doesNotThrow(() => {
      validateShape({ name: "save-login", fields: ["u", "p", ""] });
    });
    assert.doesNotThrow(() => {
      validateShape({ name: "selection", fields: ["ACCESSIBILITY", "CARD", ""] });
    });
  });

  void it("reads the shape line and the bad-shape outcome", () => {
    const report = parseSenderLog(
      "I P3FIX: sender shape=save-login lengths=4,8,0\nI P3FIX: sender outcome=bad-shape\n",
    );
    assert.deepEqual(report.shape, { name: "save-login", lengths: [4, 8, 0] });
    assert.equal(report.outcome, "bad-shape");
  });
});
