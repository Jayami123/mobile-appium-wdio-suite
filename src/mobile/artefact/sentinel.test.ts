import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  cleanupFiles,
  CleanupError,
  currentRunId,
  isQaOwnedName,
  listQaOwned,
  qaBase,
  sentinelName,
  sentinelPrefix,
} from "./sentinel.js";
import { quoted, type Sh } from "./sh.js";

/** A fake device directory: `ls` lists it, `rm -f` removes from it, unless `stuck` names a file that will not go. */
function fakeDevice(files: string[], stuck: string[] = []): { sh: Sh; files: string[]; commands: string[] } {
  const state = { files: [...files], commands: [] as string[] };
  const sh: Sh = (command) => {
    state.commands.push(command);
    if (command.startsWith("ls -1A")) return Promise.resolve(`${state.files.join("\n")}\n`);
    const rm = /^rm -f '(?:.*\/)([^/']+)'$/.exec(command);
    if (rm?.[1] !== undefined && !stuck.includes(rm[1])) state.files = state.files.filter((f) => f !== rm[1]);
    return Promise.resolve("");
  };
  return {
    sh,
    get files() {
      return state.files;
    },
    commands: state.commands,
  };
}

void describe("sentinel names", () => {
  void it("builds a run-unique prefix and names", () => {
    const prefix = sentinelPrefix("47570000000", "P3-AF-FILE-001");
    assert.equal(prefix, "p3af-47570000000-file-001-");
    assert.equal(sentinelName(prefix, "truncated.docx"), "p3af-47570000000-file-001-truncated.docx");
    assert.throws(() => sentinelName("other-", "x.pdf"));
    assert.throws(() => sentinelPrefix("a b", "P3-AF-FILE-001"));
    assert.throws(() => sentinelPrefix("1", "P3-AF-FILE 001"));
  });

  void it("treats a hidden pending or trashed copy of a QA file as QA-owned, and nothing else with a dot", () => {
    assert.equal(qaBase(".pending-1796000000-p3af-1-x.pdf"), "p3af-1-x.pdf");
    assert.equal(isQaOwnedName(".pending-1796000000-p3af-1-x.pdf"), true);
    assert.equal(isQaOwnedName(".trashed-1796000000-p3af-1-x (1).pdf"), true);
    assert.equal(isQaOwnedName(".pending-1796000000-holiday.jpg"), false);
    assert.equal(isQaOwnedName(".hidden-p3af-1-x.pdf"), false);
    assert.equal(isQaOwnedName(".pending-17-"), false);
  });

  void it("takes the run id from the environment, else local", () => {
    assert.equal(currentRunId({ GITHUB_RUN_ID: "123" }), "123");
    assert.equal(currentRunId({ GITHUB_RUN_ID: "1; rm -rf /" }), "local");
    assert.equal(currentRunId({}), "local");
  });

  void it("classifies as QA-owned only plain names with the root, and never the smoke fixture", () => {
    assert.equal(isQaOwnedName("p3af-1-file-001-x.pdf"), true);
    assert.equal(isQaOwnedName("artefact-smoke-fixture.pdf"), false);
    assert.equal(isQaOwnedName("p3af-"), false);
    assert.equal(isQaOwnedName("p3af-a/../b"), false);
    assert.equal(isQaOwnedName("p3af-a'b"), false);
    assert.equal(isQaOwnedName("p3af-1-race-001-a (1).pdf"), true);
    assert.equal(isQaOwnedName("p3af-1-x;rm.pdf"), false);
    assert.equal(isQaOwnedName("p3af-1-x$(id).pdf"), false);
    assert.equal(isQaOwnedName(""), false);
  });
});

void describe("cleanupFiles", () => {
  void it("removes only the QA files with the prefix and keeps everything else", async () => {
    const device = fakeDevice(["artefact-smoke-fixture.pdf", "p3af-1-a-x.pdf", "p3af-1-b-y.pdf", "holiday.jpg"]);
    const removed = await cleanupFiles(device.sh, "P3-AF-X", ["/sdcard/Download"], "p3af-1-a-");
    assert.equal(removed, 1);
    assert.deepEqual(device.files, ["artefact-smoke-fixture.pdf", "p3af-1-b-y.pdf", "holiday.jpg"]);
  });

  void it("the final sweep removes every QA file of any run", async () => {
    const device = fakeDevice(["p3af-1-a-x.pdf", "p3af-2-b-y.pdf", "keep.txt"]);
    assert.equal(await cleanupFiles(device.sh, "sweep", ["/sdcard/Download"]), 2);
    assert.deepEqual(device.files, ["keep.txt"]);
  });

  void it("throws a labelled error when a file will not go", async () => {
    const device = fakeDevice(["p3af-1-a-x.pdf"], ["p3af-1-a-x.pdf"]);
    await assert.rejects(
      cleanupFiles(device.sh, "P3-AF-FILE-001", ["/sdcard/Download"]),
      (error: unknown) =>
        error instanceof CleanupError && /^CLEANUP FAILED: P3-AF-FILE-001, 1 file\(s\) left/.test(error.message),
    );
  });

  void it("lists nothing for an absent directory and refuses an unsafe path", async () => {
    assert.deepEqual(await listQaOwned(() => Promise.resolve("\n"), "/nope"), []);
    assert.throws(() => quoted("/sdcard/x'; rm -rf /"));
  });
});
