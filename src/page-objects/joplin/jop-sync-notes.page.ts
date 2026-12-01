import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import { shortestInterval, type IntervalChoice } from "../../oracles/jop-sync-interval.js";

/**
 * Lane 4 Joplin note-list, drawer and editor page object. Every selector was observed in a probe artifact of
 * p3-lane4-probe-round1-46195137450 (main and drawer dumps), round2-46227744465 (speed-dial), round3-46229252275
 * (editor fields, geolocation dialog) and round4-46230075844 (geolocation dismissal). The evidence doc lists each one.
 *
 * Weak selectors (documented, with mitigation): the drawer's first-note x position is the only drawer-open check
 * (dump before the tap and after it), and the geolocation prompt is matched by its text "Save geolocation?".
 */

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const SEL = {
  addNew: 'android=new UiSelector().description("Add new")',
  newNote: 'android=new UiSelector().description("New note")',
  geoNo: 'android=new UiSelector().description("No")',
  sidebar: 'android=new UiSelector().description("Sidebar")',
  synchronize: 'android=new UiSelector().description("Synchronize")',
  editText: 'android=new UiSelector().className("android.widget.EditText")',
  configuration: 'android=new UiSelector().description("Configuration")',
  syncStatusEntry: 'android=new UiSelector().description("Tools, Logs, profiles, sync status")',
} as const;

const MAIN_MARKER = 'content-desc="Add new"';
const GEO_PROMPT = "Save geolocation?";

/** True when the note list (the Add new control) is the screen in front. Used for the end-of-spec screen check. */
export async function noteListShowing(driver: Browser): Promise<boolean> {
  return (await driver.getPageSource()).includes(MAIN_MARKER);
}

/**
 * Precondition for every spec: wait for the note list before any other step (probe rounds 8 to 10 waited up to 120 s).
 * No back presses here: if the list does not appear, the screen is saved and the failure names what was on screen.
 */
export async function waitForNoteList(driver: Browser, ev: Evidence, capMs = 120_000): Promise<void> {
  const start = Date.now();
  for (;;) {
    const src = await driver.getPageSource();
    if (src.includes(MAIN_MARKER)) return;
    if (Date.now() - start >= capMs) {
      await ev.capture("precondition-not-note-list", src);
      const texts = [...src.matchAll(/text="([^"]{1,60})"/g)]
        .map((m) => m[1] ?? "")
        .filter((t) => t !== "")
        .slice(0, 6);
      throw new Error(
        `jop-sync precondition: note list not shown within ${String(capMs)} ms; text on screen: ${JSON.stringify(texts)}`,
      );
    }
    await sleep(3000);
  }
}

/** Back presses until the note list (the Add new control) is in front. Each step is dumped. Bounded at six. */
export async function ensureMain(driver: Browser, ev: Evidence): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const src = await driver.getPageSource();
    if (src.includes(MAIN_MARKER)) return;
    await ev.capture(`nav-main-${String(i)}`, src);
    await driver.back();
    await sleep(1500);
  }
  throw new Error("jop-sync: note list not reached within six back presses");
}

/** Dismisses the one-time geolocation prompt with "No" when it is in front. Returns true when it was dismissed. */
export async function dismissGeolocationPrompt(driver: Browser, ev: Evidence): Promise<boolean> {
  const src = await driver.getPageSource();
  if (!src.includes(GEO_PROMPT)) return false;
  await ev.capture("geolocation-prompt", src);
  await (await driver.$(SEL.geoNo)).click();
  await sleep(1000);
  return true;
}

/**
 * Creates a note through the UI: Add new, New note, geolocation dismissal, then title and body into the two EditText
 * fields (polled up to 20 s). Returns to the note list and asserts the title is on it.
 */
export async function createNote(driver: Browser, ev: Evidence, title: string, body: string): Promise<void> {
  await ensureMain(driver, ev);
  await (await driver.$(SEL.addNew)).click();
  await sleep(1500);
  await (await driver.$(SEL.newNote)).click();
  await sleep(2000);
  await dismissGeolocationPrompt(driver, ev);
  let fields: WebdriverIO.Element[] = [];
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    fields = Array.from(await driver.$$(SEL.editText));
    if (fields.length >= 2) break;
    await sleep(1000);
  }
  await ev.capture("editor", await driver.getPageSource());
  if (fields.length < 2) throw new Error("jop-sync: editor fields not found within 20 s");
  const [titleField, bodyField] = fields;
  if (titleField === undefined || bodyField === undefined) throw new Error("jop-sync: editor field handles missing");
  await titleField.setValue(title);
  await closeKeyboard(driver);
  await bodyField.setValue(body);
  await closeKeyboard(driver);
  await driver.back();
  await sleep(2500);
  await ensureMain(driver, ev);
  const list = await driver.getPageSource();
  if (!list.includes(title)) throw new Error("jop-sync: created title is not on the note list");
}

async function closeKeyboard(driver: Browser): Promise<void> {
  if (await driver.isKeyboardShown()) await driver.hideKeyboard();
}

/** Opens the drawer and confirms it by the first note's x position (closed 0, open about 250). */
export async function openDrawer(driver: Browser, ev: Evidence): Promise<void> {
  await ensureMain(driver, ev);
  await (await driver.$(SEL.sidebar)).click();
  await sleep(2000);
  const src = await ev.capture("drawer", await driver.getPageSource());
  const m = /content-desc="1\. Welcome to Joplin!"[^>]*bounds="\[(\d+),/.exec(src);
  const x = m === null ? null : Number(m[1]);
  if (x === null || x < 100) throw new Error(`jop-sync: drawer not confirmed (first note x=${String(x)})`);
}

/** Opens the drawer and taps Synchronize. Returns the time of the tap (ms since epoch). */
export async function tapSynchronize(driver: Browser, ev: Evidence): Promise<number> {
  await openDrawer(driver, ev);
  // Round 9: a tap during a running sync finds Cancel instead of Synchronize. Wait for idle first, with a deadline.
  const idle = await waitIdleDrawer(driver, ev, 120_000);
  if (idle === null) throw new Error("jop-sync: a sync is still running after 120 s (Cancel shown in the drawer)");
  await (await driver.$(SEL.synchronize)).click();
  return Date.now();
}

/**
 * Waits until the drawer shows Synchronize and not Cancel (Cancel means a sync is running; round 5). Deadline-based.
 * Returns the ms it took, or null after the deadline (with a dump).
 */
export async function waitIdleDrawer(driver: Browser, ev: Evidence, timeoutMs: number): Promise<number | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const src = await driver.getPageSource();
    if (src.includes('content-desc="Synchronize"') && !src.includes('content-desc="Cancel"')) return Date.now() - start;
    await sleep(1000);
  }
  await ev.capture("never-idle", await driver.getPageSource());
  return null;
}

/** Opens Configuration then Tools, logs, profiles, sync status (round 4 sync-status-screen path). */
export async function openSyncStatus(driver: Browser, ev: Evidence): Promise<string> {
  await openDrawer(driver, ev);
  await (await driver.$(SEL.configuration)).click();
  await sleep(2000);
  await (await driver.$(SEL.syncStatusEntry)).click();
  await sleep(2000);
  return ev.capture("sync-status", await driver.getPageSource());
}

const SYNC_SETTINGS_ENTRY = 'android=new UiSelector().description("Synchronization, Sync, encryption, proxy")';

/**
 * Reads the sync-target dropdown on the Synchronization screen, then acts on the value it finds (lane-owned replacement for
 * the Lane 0 selectWebDav, which assumed the value was "(None)"; run 3 showed it can already be WebDAV):
 *  - "WebDAV": kept, nothing is tapped.
 *  - "(None)": WebDAV is selected from the dropdown.
 *  - anything else: a precondition failure, with the screen dumped.
 * The screen is dumped every time, before the value is read. Returns the value it found.
 */
export async function ensureWebDavTarget(driver: Browser, ev: Evidence): Promise<"WebDAV" | "(None)"> {
  await openDrawer(driver, ev);
  await (await driver.$(SEL.configuration)).click();
  await sleep(2000);
  await (await driver.$(SYNC_SETTINGS_ENTRY)).click();
  await sleep(2000);
  const before = await driver.getPageSource();
  await ev.capture("sync-settings-dropdown", before);
  const value: "WebDAV" | "(None)" | undefined = /text="WebDAV"/.test(before)
    ? "WebDAV"
    : /text="\(None\)"/.test(before)
      ? "(None)"
      : undefined;
  ev.log(`sync-target dropdown value: ${value ?? "unrecognised"}`);
  if (value === undefined) {
    throw new Error("precondition: sync-target dropdown value not recognised (see sync-settings-dropdown dump)");
  }
  if (value === "(None)") {
    await (await driver.$('android=new UiSelector().text("(None)")')).click();
    await sleep(1000);
    await (await driver.$('android=new UiSelector().text("WebDAV")')).click();
    await sleep(2000);
    await ev.capture("sync-settings-after-select", await driver.getPageSource());
  }
  for (let i = 0; i < 10; i++) {
    if ((await driver.getPageSource()).includes('text="WebDAV URL"')) return value;
    await sleep(1000);
  }
  throw new Error("precondition: WebDAV settings fields did not appear (see sync-settings-after-select dump)");
}

/**
 * Sets Joplin's "Synchronization interval" to the shortest option the dropdown offers, on the Synchronization screen (the
 * screen ensureWebDavTarget leaves open). The options are read from a dump each run, and the applied value is read back.
 * Source for the interval's existence: the Synchronization screen in probe dumps (label "Synchronization interval").
 */
export async function setShortestSyncInterval(driver: Browser, ev: Evidence): Promise<IntervalChoice> {
  await ev.capture("sync-interval-before", await driver.getPageSource());
  await (await driver.$('android=new UiSelector().textContains("Synchronization interval")')).click();
  await sleep(1500);
  const opened = await driver.getPageSource();
  await ev.capture("sync-interval-options", opened);
  const labels = [...opened.matchAll(/text="([^"]*)"/g)].map((m) => m[1] ?? "");
  const choice = shortestInterval(labels);
  await (await driver.$(`android=new UiSelector().text("${choice.label}")`)).click();
  await sleep(1500);
  const after = await driver.getPageSource();
  await ev.capture("sync-interval-after", after);
  if (!after.includes(`text="${choice.label}"`)) {
    throw new Error(`precondition: sync interval not applied: ${choice.label} is not on the screen after selection`);
  }
  ev.log(`sync interval set to ${choice.label} (${String(choice.minutes)} minutes)`);
  return choice;
}
