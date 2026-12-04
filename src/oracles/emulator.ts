import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Browser } from "webdriverio";
import type { Evidence } from "../fixtures/evidence.js";
import { adb, clearLogcat, keyEvent, shell, tap, typeByKeys, typeText } from "./adb.js";
import {
  byId,
  caListingOk,
  centre,
  findPermissionDialog,
  parseFocus,
  parseNodes,
  type Focus,
  type UiNode,
} from "./ui.js";

const execFileAsync = promisify(execFile);

/** Device-side helpers shared by the Element X and OpenTodo smokes. Every wait is a bounded poll; there are no retries. */

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A step could not confirm its expected screen or element. The smoke fails with the step name; no silent skip. */
export class StepFailure extends Error {
  constructor(
    readonly step: string,
    detail: string,
  ) {
    super(`${step}: ${detail}`);
  }
}

export async function pollUntil<T>(
  fn: () => Promise<T | undefined>,
  opts: { timeoutMs: number; intervalMs: number },
): Promise<{ value: T | undefined; ok: boolean; elapsedMs: number }> {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value !== undefined) return { value, ok: true, elapsedMs: Date.now() - started };
    if (Date.now() - started + opts.intervalMs >= opts.timeoutMs)
      return { value: undefined, ok: false, elapsedMs: Date.now() - started };
    await sleep(opts.intervalMs);
  }
}

export async function focusedApp(): Promise<Focus | undefined> {
  const win = await shell("dumpsys window windows");
  const act = await shell("dumpsys activity activities");
  return parseFocus(win, act);
}

/** Fresh start: stop, clear data, clear logcat once, launch with `am start -W`. Returns the launch output (no secrets). */
export async function launchFresh(pkg: string, activity: string): Promise<string> {
  await shell(`am force-stop ${pkg}`);
  await shell(`pm clear ${pkg}`);
  await clearLogcat();
  return (await shell(`am start -W -n ${pkg}/${activity}`)).trim();
}

export async function waitForFocus(pkg: string, timeoutMs: number): Promise<Focus> {
  const r = await pollUntil(
    async () => {
      const f = await focusedApp();
      return f?.pkg === pkg ? f : undefined;
    },
    { timeoutMs, intervalMs: 3000 },
  );
  if (r.value === undefined)
    throw new StepFailure("launch", `${pkg} did not take the focus within ${String(timeoutMs / 1000)} s`);
  return r.value;
}

/** Turns off the keyboard's contacts prompt up front, as far as adb allows. The dialog guard still runs regardless. */
export async function disableImeContactsPrompt(ev: Evidence): Promise<void> {
  const ime = (await shell("settings get secure default_input_method")).trim();
  const pkg = ime.includes("/") ? ime.split("/")[0] : undefined;
  if (pkg === undefined) {
    ev.log("ime contacts prompt: no ime package found");
    return;
  }
  for (const [label, cmd] of [
    ["revoke", `pm revoke ${pkg} android.permission.READ_CONTACTS`],
    ["user-fixed", `pm set-permission-flags ${pkg} android.permission.READ_CONTACTS user-fixed`],
    ["appops-ignore", `appops set ${pkg} READ_CONTACTS ignore`],
  ] as const) {
    try {
      await shell(cmd);
      ev.log(`ime contacts prompt: ${label} ok`);
    } catch {
      ev.log(`ime contacts prompt: ${label} failed`);
    }
  }
}

/**
 * SP-15 as a typed helper: writes the harness CA (public certificate only) into the emulator's USER certificate store as
 * root, and checks owner system and mode 644. The system store is not touched. Whether the app trusts it shows only in
 * the app's behaviour; Element X v26.11.1 did in run 47191427051.
 */
export async function installUserCa(caCertPath: string, ev: Evidence): Promise<string> {
  const { stdout } = await execFileAsync("openssl", ["x509", "-in", caCertPath, "-subject_hash_old", "-noout"]);
  const hash = stdout.trim();
  if (!/^[0-9a-f]{8}$/.test(hash)) throw new StepFailure("install-ca", "openssl did not return a subject hash");
  const dir = "/data/misc/user/0/cacerts-added";
  await adb(["root"]);
  await adb(["wait-for-device"]);
  const id = await shell("id");
  if (!id.includes("uid=0")) throw new StepFailure("install-ca", "adb shell is not root");
  await adb(["push", caCertPath, `/data/local/tmp/${hash}.0`]);
  await shell(
    `mkdir -p ${dir} && cp /data/local/tmp/${hash}.0 ${dir}/${hash}.0 && chown system:system ${dir}/${hash}.0 && chmod 644 ${dir}/${hash}.0 && restorecon ${dir}/${hash}.0`,
  );
  await shell(`rm -f /data/local/tmp/${hash}.0`);
  const listing = (await shell(`ls -laZ ${dir}/${hash}.0`)).trim();
  ev.log(`user CA written, subject hash ${hash}: ${caListingOk(listing, hash) ? "owner system, mode 644" : "NOT OK"}`);
  if (!caListingOk(listing, hash)) throw new StepFailure("install-ca", "CA file missing or wrong owner or mode");
  return hash;
}

export async function tapNode(node: UiNode): Promise<void> {
  const c = centre(node);
  await tap(c.x, c.y);
}

/** Saves the page source and a screenshot, and returns the parsed nodes. */
export async function dump(driver: Browser, ev: Evidence, label: string): Promise<UiNode[]> {
  return parseNodes(await ev.capture(label, await driver.getPageSource()));
}

/**
 * Dismisses system and keyboard permission dialogs that are not the app's own. Denies, never grants. At most 6 rounds,
 * each with a fresh page source. Returns how many dialogs were dismissed.
 */
export async function dismissSystemDialogs(
  driver: Browser,
  appPkg: string,
  ev: Evidence,
  step: string,
): Promise<number> {
  let dismissed = 0;
  for (let i = 0; i < 6; i += 1) {
    const found = findPermissionDialog(parseNodes(await driver.getPageSource()), appPkg);
    if (found?.deny === undefined) break;
    await ev.capture(`${step}-dialog-${String(i)}`, await driver.getPageSource());
    ev.log(`${step}: dismissed ${found.deny.pkg} dialog "${found.deny.message}"`);
    await tapNode(found.deny.deny);
    dismissed += 1;
    await sleep(2000);
  }
  return dismissed;
}

export interface TapOptions {
  readonly timeoutMs?: number;
  readonly intervalMs?: number;
}

/**
 * Dialog guard, dump, find with an exact matcher, tap `tapOn` (default: the node itself), then assert the expected next
 * screen with a bounded poll. If the node or the next screen is missing, the step fails and the dump is kept.
 */
export async function tapAndExpect(
  driver: Browser,
  ev: Evidence,
  step: string,
  appPkg: string,
  find: (n: UiNode) => boolean,
  expectNext: (nodes: UiNode[]) => boolean,
  opts: TapOptions & { tapOn?: (nodes: UiNode[], found: UiNode) => UiNode | undefined } = {},
): Promise<UiNode[]> {
  await dismissSystemDialogs(driver, appPkg, ev, `${step}-before`);
  const nodes = await dump(driver, ev, `${step}-before`);
  const found = nodes.find((n) => n.pkg === appPkg && find(n));
  if (found === undefined) throw new StepFailure(step, "element to tap not found (exact matcher)");
  const target = opts.tapOn ? opts.tapOn(nodes, found) : found;
  if (target === undefined) throw new StepFailure(step, "no tappable node for the matched element");
  await tapNode(target);
  ev.log(`${step}: tapped id="${target.id}" text="${found.text}"`);
  const r = await pollUntil(
    async () => {
      await dismissSystemDialogs(driver, appPkg, ev, `${step}-after`);
      const next = parseNodes(await driver.getPageSource());
      return expectNext(next) ? next : undefined;
    },
    { timeoutMs: opts.timeoutMs ?? 20_000, intervalMs: opts.intervalMs ?? 2000 },
  );
  if (r.value === undefined) {
    await dump(driver, ev, `${step}-expectation-missed`);
    throw new StepFailure(step, `expected next screen not seen within ${String((opts.timeoutMs ?? 20_000) / 1000)} s`);
  }
  return r.value;
}

/** `input text` refuses "@", so the text is split on it and Android's KEYCODE_AT (77) is sent between the chunks. */
export async function typeSplitOnAt(text: string, byKeys: boolean): Promise<void> {
  const parts = text.split("@");
  for (const [i, part] of parts.entries()) {
    if (i > 0) await keyEvent(77);
    if (part === "") continue;
    if (byKeys) await typeByKeys(part);
    else await typeText(part);
  }
}

/**
 * Types into a field found with an exact matcher. Guard before the tap, after the keyboard opens, and after typing.
 * Up to 3 rounds (input text, key events, input text). The field text is verified (exact for plain text, length for secrets).
 */
export async function typeInto(
  driver: Browser,
  ev: Evidence,
  step: string,
  appPkg: string,
  find: (n: UiNode) => boolean,
  text: string,
  secret = false,
): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await dismissSystemDialogs(driver, appPkg, ev, `${step}-a${String(round)}`);
    let field = parseNodes(await driver.getPageSource()).find((n) => n.pkg === appPkg && find(n));
    if (field === undefined) {
      await dump(driver, ev, `${step}-field-missing`);
      throw new StepFailure(step, "field not found (exact matcher)");
    }
    await tapNode(field);
    await sleep(1000);
    await dismissSystemDialogs(driver, appPkg, ev, `${step}-b${String(round)}`);
    field = parseNodes(await driver.getPageSource()).find((n) => n.pkg === appPkg && find(n)) ?? field;
    await tapNode(field);
    await sleep(500);
    await shell("input keycombination 113 29");
    await keyEvent(67);
    await typeSplitOnAt(text, round === 1 && /^[A-Za-z0-9_-]*(@[A-Za-z0-9_-]*)*$/.test(text));
    await sleep(800);
    await dismissSystemDialogs(driver, appPkg, ev, `${step}-c${String(round)}`);
    const after = (await dump(driver, ev, `${step}-typed-${String(round)}`)).find((n) => n.pkg === appPkg && find(n));
    if (after !== undefined && (secret ? after.text.length === text.length : after.text === text)) {
      ev.log(
        `${step}: typed ${secret ? `<${String(text.length)} chars hidden>` : text} (verified, round ${String(round)})`,
      );
      return;
    }
  }
  throw new StepFailure(step, "typed text not verified after 3 rounds");
}

/** Hides the soft keyboard (never Back). If that throws, scrolls to the resource id with UiScrollable. */
export async function hideKeyboardOrScrollTo(driver: Browser, ev: Evidence, resourceId: string): Promise<string> {
  try {
    await driver.hideKeyboard();
    return "hideKeyboard";
  } catch {
    ev.log("hideKeyboard threw; using UiScrollable");
    await driver.$(
      `android=new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().resourceId("${resourceId}"))`,
    );
    return "UiScrollable";
  }
}

export { byId };
