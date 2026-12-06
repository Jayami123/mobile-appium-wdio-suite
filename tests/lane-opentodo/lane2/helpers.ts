import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { dumpLogcat, shell } from "../../../src/oracles/adb.js";
import { login, sleep, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { taskTitles } from "../../../src/mobile/opentodo/rest.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";

/** Helpers shared by the lane 2 specs. Every one takes the kit it works on. */
export const PKG = "app.opentodo";

/** The owner's task titles on the server (a new cookie session each call). */
export async function serverTitles(kit: Kit): Promise<string[]> {
  return taskTitles((await (await login(kit, "owner")).listTasks()).body);
}

export const countTitle = async (kit: Kit, title: string): Promise<number> =>
  (await serverTitles(kit)).filter((t) => t === title).length;

/** Adds one task through the add dialog (bottom bar button, input, submit). Typed with setValue and no keyboard hide. */
export async function addTaskInApp(kit: Kit, title: string): Promise<void> {
  await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
  await waitReady(browser, async () => (await browser.$(OTX.dialogInput).isDisplayed()) || undefined, {
    what: "the add dialog's input",
    timeoutMs: 30_000,
  });
  await browser.$(OTX.dialogInput).setValue(title);
  await tapOn(browser, OTX.dialogSubmit, { ...kit.common, name: "add task (dialog)" });
}

/** The top resumed activity line of `dumpsys activity`, whitespace squeezed. */
export async function resumedLine(): Promise<string> {
  return (await shell(`dumpsys activity activities | grep -E "topResumedActivity" | head -1; true`))
    .trim()
    .replace(/\s+/g, " ");
}

/** Count of the app's MainActivity records in the activity dump (the activity exists, resumed or not). */
export async function activityRecords(): Promise<number> {
  const out = await shell(`dumpsys activity activities | grep -c "ActivityRecord{.*${PKG}/.MainActivity"; true`);
  return Number(out.trim() || "0");
}

export async function appPid(): Promise<string> {
  return (await shell(`pidof ${PKG}; true`)).trim();
}

/** Crash and ANR lines for the package in the logcat buffer: only counts leave this function. */
export async function crashCount(): Promise<{ fatal: number; anr: number }> {
  const log = (await dumpLogcat()).toString("utf8");
  const fatal = (
    log.match(new RegExp(`FATAL EXCEPTION[^\\n]*\\n[^\\n]*Process: ${PKG.replace(".", "\\.")}`, "g")) ?? []
  ).length;
  const anr = (log.match(/ANR in app\.opentodo/g) ?? []).length;
  return { fatal, anr };
}

/** Waits for an exact count of a title on the server, then holds the count steady for `holdMs` (no late duplicate). */
export async function waitCount(
  kit: Kit,
  title: string,
  want: number,
  timeoutMs: number,
  holdMs = 10_000,
): Promise<void> {
  await waitReady(browser, async () => ((await countTitle(kit, title)) === want ? true : undefined), {
    what: `${String(want)} task(s) titled ${title} on the server`,
    timeoutMs,
    intervalMs: 3000,
  });
  await sleep(holdMs);
  assert.equal(await countTitle(kit, title), want, `the count of ${title} changed after it settled`);
}
