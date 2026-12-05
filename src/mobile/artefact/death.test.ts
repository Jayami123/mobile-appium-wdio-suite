import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { classifyDeath, diedFromLog } from "./death.js";

const PKG = "com.chethan616.clearpdf";

void describe("classifyDeath", () => {
  void it("is quiet on a healthy log, and on another package's trouble", () => {
    const log = [
      "12-05 22:35:47.203 505 6676 I ActivityManager: Killing 2475:io.appium.uiautomator2.server/u0a144 (adj 0): stop",
      "12-05 22:35:47.616 7157 7161 I han616.clearpdf: Wrote stack traces to tombstoned",
      "E AndroidRuntime: FATAL EXCEPTION: main",
      "E AndroidRuntime: Process: com.other.app, PID: 55",
    ].join("\n");
    const verdict = classifyDeath(log, PKG);
    assert.equal(diedFromLog(verdict), false);
    assert.deepEqual(verdict.lines, []);
  });

  void it("finds a low-memory kill, a Java OOM, a native signal and a Java crash of the package", () => {
    assert.equal(
      classifyDeath(`I ActivityManager: Killing 7157:${PKG}/u0a140 (adj 0): excessive memory`, PKG).oomKill,
      true,
    );
    assert.equal(
      classifyDeath(`E AndroidRuntime: java.lang.OutOfMemoryError: Failed to allocate 67108864 bytes`, PKG).javaOom,
      true,
    );
    assert.equal(
      classifyDeath(`F libc: Fatal signal 11 (SIGSEGV), code 1, tid 7161 (RenderThread) >>> ${PKG} <<<`, PKG)
        .nativeCrash,
      true,
    );
    const java = ["E AndroidRuntime: FATAL EXCEPTION: main", `E AndroidRuntime: Process: ${PKG}, PID: 7157`].join("\n");
    assert.equal(classifyDeath(java, PKG).javaCrash, true);
    assert.equal(diedFromLog(classifyDeath(java, PKG)), true);
  });

  void it("finds a process death in the events buffer", () => {
    const line = `12-05 22:49:05.123  505  520 I am_proc_died: [0,7157,${PKG},935,3]`;
    assert.equal(classifyDeath(line, PKG).procDied, true);
    assert.equal(diedFromLog(classifyDeath(line, PKG)), true);
    assert.equal(classifyDeath("I am_proc_died: [0,12,com.other.app,0,0]", PKG).procDied, false);
  });

  void it("does not count a Process line without a FATAL EXCEPTION header", () => {
    assert.equal(classifyDeath(`I something: Process: ${PKG}, PID: 7157`, PKG).javaCrash, false);
  });
});
