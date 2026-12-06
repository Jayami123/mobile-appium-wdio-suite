import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { aapt2, badgingPermissions } from "../../../src/mobile/artefact/aapt.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { requestedPermissions } from "../../../src/mobile/artefact/package-dump.js";
import { probeProcess } from "../../../src/mobile/artefact/process-death.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { exposedListeners, offDeviceRows, parseProcNet, type SocketRow } from "../../../src/mobile/artefact/sockets.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { tapByName, tapPageCanvas } from "../lane1/edit-support.js";
import { CaseRun } from "../lane1/support.js";
import { APK_PATH } from "./apk.js";

/**
 * P3-AF-NET-001: the network claim. Plan oracle: is INTERNET requested? If not, no socket opens during a session. Four device-side facts, no proxy (docs/plans/2026-12-06-p3-af-lane2.md, D8):
 * (1) the permission list from `aapt2 dump badging` of the pinned APK and from `dumpsys package` of the installed one has no INTERNET (lane 0 badging, run 47557726406, and
 * lane 2 discovery h1a, run 47637318033: five permissions, none network); (2) the app process's groups in /proc/<pid>/status do not contain 3003 (inet) (discovery: `Groups: 9997 20141 50141`);
 * (3) over a session that opens, edits and closes a file, the sockets of the app's uid in /proc/net/tcp, tcp6, udp and udp6 show no connection to a non-loopback peer and no listener bound off loopback
 * (sampled after each step and once a second for 6 s at the end; a socket that opens and closes between two samples would be missed, which this case cannot rule out);
 * (4) the documents (docs/findings/P3-AF-OBS-002-network-claims-and-the-apk.md): PRIVACY.md (7 Nov 2026) says the app "does not request Android's `INTERNET` permission, so it cannot reach the network";
 * SECURITY.md line 19 says the FOSS build "can make requests for the optional Office engine download and when converting a web address you enter to PDF". Result: PRIVACY.md and the APK agree; the SECURITY.md
 * paragraph does not apply to this APK, which requests no INTERNET.
 *
 * Wait limits (seconds): placing 10, picker route 34, Edit PDF 6, Add text 6, the field 6, Done 6, the closing samples 8 = 76, reset 20 = 96.
 */
const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };
const caseId = "P3-AF-NET-001";

describe(`${caseId} the app opens no network socket and asks for no INTERNET`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  it(`${caseId} no INTERNET in the APK or the install, no inet group, no off-device socket in a session`, async () => {
    const name = sentinelName(prefix, "net.pdf");
    const rows: SocketRow[] = [];
    let everyUidRows = 0;
    let uid = -1;
    const sample = async (): Promise<void> => {
      for (const f of ["tcp", "tcp6", "udp", "udp6"]) {
        const all = parseProcNet(f, await shell(`cat /proc/net/${f}`));
        everyUidRows += all.length;
        rows.push(...all.filter((r) => r.uid === uid));
      }
    };
    try {
      await c.clearLogs();
      const badging = badgingPermissions(aapt2(["dump", "badging", APK_PATH()]));
      const installed = requestedPermissions(await shell(`dumpsys package ${c.app.appPackage}`));
      c.log(`${caseId}: permissions in the APK: ${badging.join(" | ")}`);
      c.log(`${caseId}: permissions requested by the install: ${installed.join(" | ")}`);
      assert.equal(badging.includes("android.permission.INTERNET"), false, "the APK requests INTERNET");
      assert.equal(installed.includes("android.permission.INTERNET"), false, "the installed package requests INTERNET");
      assert.ok(badging.length > 0 && installed.length > 0, "a permission list could not be read");

      await placeBytes(name, buildPdf(), deviceSh, 10_000);
      await openThroughPicker(browser, c.app, c.common, name, LIMITS);
      const state = await probeProcess(deviceSh, c.app.appPackage);
      if (!state.alive) throw new Error("the app process is not alive");
      const pid = state.pid;
      const status = await shell(`grep -E "^(Uid|Groups)" /proc/${String(pid)}/status`);
      const uidMatch = /Uid:\s+(\d+)/.exec(status);
      const groups =
        /Groups:\s*([\d ]*)/
          .exec(status)?.[1]
          ?.trim()
          .split(/\s+/)
          .filter((g) => g !== "") ?? [];
      assert.ok(uidMatch?.[1] !== undefined, "the app uid could not be read from /proc/<pid>/status");
      uid = Number(uidMatch[1]);
      c.log(`${caseId}: uid ${String(uid)}, groups ${groups.join(" ")}`);
      assert.equal(groups.includes("3003"), false, "the app process is in group 3003 (inet)");

      await sample();
      await tapByName("Edit PDF", 6_000);
      await tapByName("Add text", 6_000);
      await tapPageCanvas(c.log);
      await sample();
      await tapByName("Done", 6_000);
      await sample();
      let n = 0;
      await waitReady(
        browser,
        async () => {
          await sample();
          n++;
          return n >= 6 ? true : false;
        },
        { what: "six one-second socket samples", timeoutMs: 8_000, intervalMs: 1_000 },
      );
      // Positive control (run 47640904941 saw 0 rows of the app's uid): the sampler must see sockets of SOME uid, or an empty answer proves nothing.
      c.log(`${caseId}: sampler control: ${String(everyUidRows)} socket rows of all uids over the samples`);
      assert.ok(
        everyUidRows > 0,
        "the sampler saw no sockets of any uid: /proc/net could not be read, so an empty answer proves nothing",
      );
      const distinct = new Set(rows.map((r) => `${r.file} ${r.local} ${r.remote} ${r.state}`));
      c.log(
        `${caseId}: ${String(rows.length)} socket rows of uid ${String(uid)} in ${String(distinct.size)} distinct sockets`,
      );
      for (const d of distinct) c.log(`${caseId}: socket ${d}`);
      assert.deepEqual(
        offDeviceRows(rows, uid).map((r) => `${r.file} ${r.remote}`),
        [],
        "the app has a connection to a non-loopback peer",
      );
      assert.deepEqual(
        exposedListeners(rows, uid).map((r) => `${r.file} ${r.local}`),
        [],
        "the app has a socket bound off loopback",
      );
      await c.assertHealthy("net-001");
    } catch (error) {
      await c.evidence("net-001").catch(() => undefined);
      throw error;
    } finally {
      await c.cleanup(caseId, prefix);
    }
  });
});
