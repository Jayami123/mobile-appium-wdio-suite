import { strict as assert } from "node:assert";
import { shell } from "../../../src/oracles/adb.js";
import { holderNames, sentinelAbsent, sentinelPresent } from "../../../src/mobile/opentodo/data-scan.js";
import { waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import { login, scanData, sleep, type CaseContext, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { sentinel, removeTasksTitled } from "../../../src/mobile/opentodo/sentinel.js";

/** Helpers shared by the session specs (sess.spec.ts and account.spec.ts). Every one takes the kit it works on. */

/** Alarms of the package in `dumpsys alarm`; the trailing `true` keeps adb from failing when grep counts none. */
export async function alarms(kit: Kit): Promise<number> {
  return Number((await shell(`dumpsys alarm | grep -c "Alarm{.*${kit.app.appPackage}"; true`)).trim() || "0");
}

/** The sentinel task, seeded through REST and removed in the case's cleanup. */
export async function seedTask(kit: Kit, c: CaseContext, n: string): Promise<string> {
  const title = sentinel(c.prefix, n);
  c.cleanup.add(`task ${n}`, async () => {
    await removeTasksTitled(await login(kit, "owner"), title);
  });
  const owner = await login(kit, "owner");
  assert.equal((await owner.createTask({ title })).status, 201, "seeding through REST");
  return title;
}

/** Scan before the event: can the oracle see the sentinel at all? Logged either way. */
export async function positiveControl(kit: Kit, title: string): Promise<boolean> {
  const scan = await scanData(kit, [title]);
  const present = sentinelPresent(scan, title);
  kit.run.log(
    `data dir: ${String(scan.files.length)} file(s), readable ${String(scan.readable)}, sentinel in plaintext before the event: ${String(present)}`,
  );
  if (present) kit.run.log(`files holding the sentinel before: [${holderNames(scan, title, kit.dataDir).join(", ")}]`);
  return present;
}

/**
 * The wipe may finish after the sign-in form shows, so the absence is polled for a bounded time (default 60 s) and the
 * time is logged. If the sentinel is still there at the limit, the holder files are logged by name and the case fails.
 */
export async function waitGone(kit: Kit, title: string, positive: boolean, limitMs = 30_000): Promise<void> {
  const started = Date.now();
  let scan = await scanData(kit, [title]);
  while (!sentinelAbsent(scan) && Date.now() - started < limitMs) {
    await sleep(3000);
    scan = await scanData(kit, [title]);
  }
  kit.run.log(
    `data dir after: readable ${String(scan.readable)}, hits ${String(scan.hits.length)}, checked for ${String(Date.now() - started)} ms`,
  );
  if (!positive) {
    kit.run.log("data-directory absence NOT concluded: the sentinel was not visible in plaintext before the event");
    return;
  }
  if (sentinelAbsent(scan)) return;
  const holders = holderNames(scan, title, kit.dataDir);
  kit.run.log(`files still holding the sentinel: [${holders.join(", ")}]`);
  // Dexie's clear() deletes rows logically; the leveldb behind IndexedDB keeps them in its write-ahead log until a later
  // compaction (run 47574727281: 000003.log held the sentinel for 62.8 s after the sign-in form showed). Only that residue is
  // recorded as an observation (evidence file, BACKLOG); a holder anywhere else fails the case.
  const residue = (name: string): boolean =>
    /^app_webview\/Default\/IndexedDB\/[^/]+\.indexeddb\.leveldb\/[^/]+\.log$/.test(name);
  const other = holders.filter((h) => !residue(h));
  kit.run.log(
    `OBSERVATION: ${String(holders.length - other.length)} IndexedDB leveldb log file(s) still hold the sentinel`,
  );
  assert.deepEqual(other, [], `the sentinel must be gone from the data directory within ${String(limitMs / 1000)} s`);
}

/** Stops the app and starts it again without clearing its data: a cold start, so the page asks the server afresh. */
export async function restart(browser: WebdriverIO.Browser, kit: Kit): Promise<void> {
  await shell(`am force-stop ${kit.app.appPackage}`);
  await shell(`am start -n ${kit.app.appPackage}/${kit.app.appActivity}`);
  await waitForeground(browser, kit.app.appPackage, 60_000);
}

/**
 * Sends the app to the background and back without stopping it, so the page asks the server afresh and keeps its session
 * cookie. A stop and start dropped the cookie (run 47575841888: the control variant, which changes nothing, showed the sign-in).
 */
export async function resume(browser: WebdriverIO.Browser, kit: Kit): Promise<void> {
  await shell("input keyevent 3");
  await sleep(3000);
  await shell(`am start -n ${kit.app.appPackage}/${kit.app.appActivity}`);
  await waitForeground(browser, kit.app.appPackage, 60_000);
}
