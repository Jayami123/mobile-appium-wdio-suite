import { strict as assert } from "node:assert";
import { shell } from "../../../src/oracles/adb.js";
import { sentinelAbsent, sentinelPresent, type DataScan } from "../../../src/mobile/opentodo/data-scan.js";
import { waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import { login, scanData, type CaseContext, type Kit } from "../../../src/mobile/opentodo/kit.js";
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
  return present;
}

export function absentAfter(kit: Kit, scan: DataScan, positive: boolean): void {
  kit.run.log(`data dir after: readable ${String(scan.readable)}, hits ${String(scan.hits.length)}`);
  if (positive) assert.equal(sentinelAbsent(scan), true, "the sentinel must be gone from the data directory");
  else kit.run.log("data-directory absence NOT concluded: the sentinel was not visible in plaintext before the event");
}

/** Stops the app and starts it again without clearing its data: a cold start, so the page asks the server afresh. */
export async function restart(browser: WebdriverIO.Browser, kit: Kit): Promise<void> {
  await shell(`am force-stop ${kit.app.appPackage}`);
  await shell(`am start -n ${kit.app.appPackage}/${kit.app.appActivity}`);
  await waitForeground(browser, kit.app.appPackage, 60_000);
}
