import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { classifyLogcat } from "./logcat.js";

const PKG = "com.example.app";

void describe("classifyLogcat", () => {
  void it("finds a fatal exception of the package", () => {
    const log = [
      "12-06 10:00:00.000  100  100 E AndroidRuntime: FATAL EXCEPTION: main",
      `12-06 10:00:00.001  100  100 E AndroidRuntime: Process: ${PKG}, PID: 100`,
      "12-06 10:00:00.002  100  100 E AndroidRuntime: java.lang.IllegalStateException",
    ].join("\n");
    const verdict = classifyLogcat(log, PKG);
    assert.equal(verdict.crash, true);
    assert.equal(verdict.anr, false);
    assert.equal(verdict.lines.length, 1);
  });

  void it("finds a native crash and an ANR", () => {
    assert.equal(classifyLogcat(`F libc : Fatal signal 11 (SIGSEGV) >>> ${PKG} <<< in tid 5`, PKG).crash, true);
    assert.equal(classifyLogcat(`E ActivityManager: ANR in ${PKG} (${PKG}/.Main)`, PKG).anr, true);
  });

  void it("ignores another process and a similar package name", () => {
    const log = [
      "E AndroidRuntime: FATAL EXCEPTION: main",
      "E AndroidRuntime: Process: com.other.app, PID: 7",
      `E ActivityManager: ANR in ${PKG}2 (x)`,
      `E ActivityManager: ANR in other.${PKG}`,
    ].join("\n");
    assert.deepEqual(classifyLogcat(log, PKG), { crash: false, anr: false, lines: [] });
  });

  void it("ignores noise that only mentions the package", () => {
    const log = [
      `I ActivityTaskManager: Displayed ${PKG}/.MainActivity: +1s200ms`,
      `W System.err: Process: ${PKG} was mentioned with no fatal header`,
      "D Zygote  : Process 4242 exited",
    ].join("\n");
    assert.equal(classifyLogcat(log, PKG).crash, false);
    assert.equal(classifyLogcat(log, PKG).anr, false);
  });
});
