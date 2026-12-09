import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  fileNames,
  holderNames,
  parseCounts,
  parseFileList,
  scanDataDir,
  sentinelAbsent,
  shellQuote,
  sentinelPresent,
} from "./data-scan.js";

const DIR = "/data/data/app.opentodo";
const S = "p3ot-12345-sess001";

void describe("parsers", () => {
  void it("parseFileList keeps absolute paths under the directory and drops error text", () => {
    const out = `${DIR}/databases/a.db\nfind: ${DIR}/x: Permission denied\n${DIR}/files/b\n/other/c\n`;
    assert.deepEqual(parseFileList(out, DIR), [`${DIR}/databases/a.db`, `${DIR}/files/b`]);
  });

  void it("parseCounts reports only positive counts", () => {
    const out = `${DIR}/a:0\n${DIR}/b:3\n${DIR}/c:x\ngarbage\n`;
    assert.deepEqual(parseCounts(out, S, DIR), [{ file: `${DIR}/b`, sentinel: S, count: 3 }]);
  });
});

void describe("scanDataDir", () => {
  const exec =
    (hit: boolean, readable = true) =>
    (command: string): Promise<string> => {
      if (command.startsWith("find")) return Promise.resolve(readable ? `${DIR}/a\n${DIR}/b\n` : "");
      return Promise.resolve(hit ? `${DIR}/a:2\n${DIR}/b:0\n` : `${DIR}/a:0\n${DIR}/b:0\n`);
    };

  void it("finds a hit by file and sentinel and never returns contents", async () => {
    const scan = await scanDataDir(DIR, [S], exec(true));
    assert.deepEqual(scan.hits, [{ file: `${DIR}/a`, sentinel: S, count: 2 }]);
    assert.equal(sentinelPresent(scan, S), true);
    assert.equal(sentinelAbsent(scan), false);
    assert.deepEqual(fileNames(scan, DIR), ["a", "b"]);
  });

  void it("names the files that hold a sentinel, relative to the directory", async () => {
    const scan = await scanDataDir(DIR, [S], exec(true));
    assert.deepEqual(holderNames(scan, S, DIR), ["a"]);
    assert.deepEqual(holderNames(scan, "p3ot-other-1", DIR), []);
  });

  void it("absent only when the directory was read and nothing hit", async () => {
    assert.equal(sentinelAbsent(await scanDataDir(DIR, [S], exec(false))), true);
  });

  void it("an unreadable directory is never 'absent' and never 'present'", async () => {
    const scan = await scanDataDir(DIR, [S], exec(false, false));
    assert.equal(scan.readable, false);
    assert.equal(sentinelAbsent(scan), false);
    assert.equal(sentinelPresent(scan, S), false);
  });

  void it("refuses a sentinel or a directory outside the safe set", async () => {
    await assert.rejects(scanDataDir(DIR, ["a b; rm -rf /"], exec(false)), /sentinel/);
    await assert.rejects(scanDataDir("/data/data/x;y", [S], exec(false)), /directory/);
    await assert.rejects(scanDataDir("/data/data/x$(id)", [S], exec(false)), /directory/);
  });

  void it("accepts WebView store names with spaces and quotes every path for the shell", async () => {
    const seen: string[] = [];
    const spy = (cmd: string): Promise<string> => {
      seen.push(cmd);
      return Promise.resolve("");
    };
    await scanDataDir("/data/data/app.opentodo/app_webview/Default/Service Worker/CacheStorage", [S], spy);
    assert.ok(
      seen.some((c) => c.includes("'/data/data/app.opentodo/app_webview/Default/Service Worker/CacheStorage'")),
    );
    assert.equal(shellQuote("a'b"), "'a'\\''b'");
  });
});
