import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { parseSyncLog, syncTerminalState } from "./jop-sync-logcat.js";

void describe("parseSyncLog", () => {
  void it("sees a clean sync: started, finished, no network error", () => {
    const log =
      "I ReactNativeJS: 'Sync: starting: Starting'\nI ReactNativeJS: 'Sync: finished: Synchronisation finished'\n";
    assert.deepEqual(parseSyncLog(log), { started: true, finished: true, networkError: false, scheduledStarts: 0 });
    assert.equal(syncTerminalState(parseSyncLog(log)), "finished");
  });

  void it("sees a sync whose request failed and that still logged finished", () => {
    const log = "E ReactNativeJS: [TypeError: Network request failed]\nI ReactNativeJS: 'Sync: finished'\n";
    assert.equal(syncTerminalState(parseSyncLog(log)), "finished-after-network-error");
  });

  void it("sees a sync still running when no finish line exists yet, even with a request error", () => {
    const log = "E ReactNativeJS: [TypeError: Network request failed]\n";
    assert.equal(syncTerminalState(parseSyncLog(log)), "running");
  });

  void it("counts scheduled sync starts separately from manual ones", () => {
    const log = "Preparing scheduled sync\nStarting scheduled sync\nStarting scheduled sync\n";
    assert.equal(parseSyncLog(log).scheduledStarts, 2);
  });
});
