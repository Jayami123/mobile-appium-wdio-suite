// TEMPORARY discovery, removed before the PR is marked ready.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, placeBytes, pullBytes } from "../../../../src/mobile/artefact/files.js";
import {
  clickableParentOfText,
  describeParent,
  describePick,
  pickNamedNode,
} from "../../../../src/mobile/artefact/name-pick.js";
import { openThroughPicker } from "../../../../src/mobile/artefact/open.js";
import { visibleNames } from "../../../../src/mobile/artefact/nodes.js";
import {
  BUSY_SETTING_PASSWORD,
  busyShown,
  countSecret,
  type EditField,
  editFieldsByTop,
  type LabelPick,
  labelledClickable,
  newProbePassword,
  ownedByPrefix,
  PROMPT_SUBMIT_LABEL,
  pdfFacts,
  promptSubmit,
  saveSafe,
  scrubbedNote,
} from "../../../../src/mobile/artefact/protect-probe.js";
import { CleanupError, sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../../src/mobile/artefact/viewer.js";
import { rawTags } from "../../../../src/mobile/artefact/tools-tabs.js";
import { hideKeyboardIfShown } from "../../../../src/mobile/typing.js";
import { shell, typeByKeys } from "../../../../src/oracles/adb.js";
import { CaseRun } from "../../lane1/support.js";
import { noter, pause, probeDir, saveShot, tapBox } from "./support.js";

/**
 * TEMPORARY discovery (P3-AF-LEAK-001, round 4, d4). Drives the whole LEAK-001 path once and records everything; no product
 * assertion. A plain one-page PDF (sentinel P3-LEAK-SENTINEL) is opened through the picker, More tools, then Encryption. A
 * per-run password is typed twice into Set password, the action is tapped, and the protected copy is read from Downloads.
 * That copy is opened through the picker, unlocked with the same password, printed from the viewer, and the app is force-
 * stopped; the new out-*.pdf files in the app cache are recorded by name, size, first bytes and literal bytes. Last, the
 * Remove password control runs on the protected copy and records where its copy goes.
 *
 * Password handling (the reason for the shape of this spec):
 * - The password is generated here, printed ONCE as `::add-mask::` before it is used anywhere, and never written to a
 *   file or a note. Every text written after it exists goes through saveSafe or scrubbedNote, which replace it with ***.
 * - It is typed with adb keycodes (`input keyevent`, src/oracles/adb.ts typeByKeys), not with the shared secret step:
 *   setValue and `mobile: type` send the characters in an Appium request, and the Appium server log is written at debug
 *   level into artifacts/artefact/, which is uploaded with no seeded-secret scan (SCAN_PRODUCTS none). No adb command
 *   line carries a character of the password, only key codes.
 * - Residual risks, not closed by this spec: a page source taken after typing (an Appium response) may carry the typed
 *   characters if the accessibility tree exposes them; the Appium log check in the after hook counts them and removes the
 *   log when they occur; a PNG cannot be scrubbed (password fields show dots, and no visibility toggle is tapped).
 * - No `adb root` here: it restarts adbd and ends a running UiAutomator2 session (the repo's rule). The cache listing is
 *   read as the shell user, and `id -u` is recorded.
 *
 * Taps are only on nodes picked from the same step's dump by a proven rule (name-pick.ts, protect-probe.ts). Anything that
 * does not match its rule exactly is recorded and not tapped, and the probe stops with a labelled note.
 */

const caseId = "P3-AF-LEAK-DISC";
/** The plain PDF's only text. The cache copies are searched for its literal bytes (found or not found). */
const SENTINEL_TEXT = "P3-LEAK-SENTINEL";
/** The header band's bottom edge in screen pixels: the viewer's own "More options" is the clickable node above it. */
const HEADER_BOTTOM = 56;
/** Exact labels from the round-4 dump and strings.xml (common_tool_set_password, tools_unlock_action, tool_encryption). */
const LABEL_SET = "Set password";
const LABEL_REMOVE = "Remove password";
const LABEL_ENCRYPTION = "Encryption";
const LABEL_MORE_TOOLS = "More tools";
const LABEL_PRINT = "Print";
const OUT_NAME = /^out-\d+\.[a-z]+$/;
/** The Appium service writes here (wdio.conf.ts: artifacts/<lane>/appium-server.log, lane artefact). */
const APPIUM_LOG = join(process.cwd(), "artifacts", "artefact", "appium-server.log");
/** Set once the password exists, for the after hook's log check. Never printed. */
let probeSecret: string | undefined;

const lines = (out: string): string[] =>
  out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
const shownName = (file: string): string => file.replace(/\.[^.]+$/, "");
const yesNo = (value: boolean): string => (value ? "yes" : "no");

const describeField = (f: EditField): object => ({
  instance: f.instance,
  password: f.password,
  enabled: f.enabled,
  bounds: f.bounds,
  hint: f.hint ?? "(no hint attribute)",
  desc: f.desc,
  textLength: f.textLength,
});

function describeLabel(pick: LabelPick): string {
  if (pick.kind === "none") return "no match, not tapped";
  if (pick.kind === "ambiguous") return `${String(pick.count)} matches, not tapped`;
  return `one match, container ${pick.bounds}, selected ${String(pick.selected)}, enabled ${String(pick.enabled)}`;
}

/** One line per tag with a name, an editable class or a click flag: class, text, desc, hint, password, clickable, bounds. */
function nodeListing(xml: string): string {
  return rawTags(xml)
    .filter(
      (t) =>
        t.attrs["bounds"] !== undefined &&
        (t.cls.includes("EditText") ||
          (t.attrs["text"] ?? "") !== "" ||
          (t.attrs["content-desc"] ?? "") !== "" ||
          t.attrs["clickable"] === "true"),
    )
    .map(
      (t) =>
        `${t.cls} text=${JSON.stringify(t.attrs["text"] ?? "")} desc=${JSON.stringify(t.attrs["content-desc"] ?? "")} hint=${t.attrs["hint"] === undefined ? "(none)" : JSON.stringify(t.attrs["hint"])} password=${t.attrs["password"] ?? ""} clickable=${t.attrs["clickable"] ?? ""} bounds=${t.attrs["bounds"] ?? ""}`,
    )
    .join("\n");
}

/** The size of a Download file by name. The caller passes only names that ownedByPrefix returned (plain characters). */
async function downloadSize(name: string): Promise<number | undefined> {
  const out = (await shell(`stat -c %s '${DOWNLOAD_DIR}/${name}' 2>/dev/null; echo`)).trim();
  return /^\d+$/.test(out) ? Number(out) : undefined;
}

/** After the spec: the Appium log is checked for the password by count only. A log that holds it is removed, never uploaded. */
function checkAppiumLog(): void {
  if (probeSecret === undefined || !existsSync(APPIUM_LOG)) return;
  const note = noter(probeDir("disc-d4-protect"));
  const count = countSecret(readFileSync(APPIUM_LOG), probeSecret);
  note(`appium-server.log: the probe secret occurs ${String(count)} time(s) (count only)`);
  if (count > 0) {
    rmSync(APPIUM_LOG);
    note("appium-server.log: removed before upload, because it held the probe secret");
  }
}

describe(`${caseId} discovery: protect, unlock, print and remove (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const cache = `/data/data/${c.app.appPackage}/cache`;

  before(async () => {
    await c.boot();
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    try {
      checkAppiumLog();
    } finally {
      await c.leakCheck();
    }
  });

  void it("d4 protect: Set password, the protected copy, the unlock, Print and the Remove control (records only)", async () => {
    const dir = probeDir("disc-d4-protect");
    const password = newProbePassword();
    probeSecret = password;
    // Printed once, before the password is used anywhere. CI masks the value in the job log from this line on.
    process.stdout.write(`::add-mask::${password}\n`);
    const note = scrubbedNote(noter(dir), password);
    const save = (file: string, text: string): void => {
      saveSafe(dir, file, text, password);
    };
    const shot = (file: string): Promise<void> => saveShot(dir, file, note);
    /** Set once the first character is about to be typed: from then on a failure writes no screenshot. */
    const typing = { started: false };
    const plain = sentinelName(prefix, "plain.pdf");

    const cacheNames = async (label: string): Promise<string[]> => {
      const out = await shell(`ls -la ${cache} 2>&1; echo "exit=$?"`);
      save(`cache-${label.replace(/\s+/g, "-")}.txt`, out);
      const outs = lines(await shell(`ls -1A ${cache} 2>/dev/null; echo`)).filter((l) => OUT_NAME.test(l));
      note(`cache ${label}: ${lines(out).at(-1) ?? ""}, out-* files ${JSON.stringify(outs)}`);
      return outs;
    };

    const listDownloads = async (label: string): Promise<string[]> => {
      const picked = ownedByPrefix(lines(await shell(`ls -1A ${DOWNLOAD_DIR} 2>/dev/null; echo`)), prefix);
      note(`downloads ${label}: ${JSON.stringify(picked.owned)}, refused ${JSON.stringify(picked.refused)}`);
      return picked.owned;
    };

    const openFromPicker = async (file: string, label: string): Promise<boolean> => {
      try {
        await openThroughPicker(browser, c.app, c.common, file);
        note(`${label}: picker route opened ${file}`);
        return true;
      } catch (error) {
        note(`${label}: picker route did not open ${file}: ${error instanceof Error ? error.message : "error"}`);
        return false;
      }
    };

    /** Opens More tools, then Encryption, from a viewer dump. The Encryption screen's dump, or undefined (not tapped). */
    const openEncryption = async (viewer: string, label: string): Promise<string | undefined> => {
      const tools = clickableParentOfText(viewer, LABEL_MORE_TOOLS);
      note(`${label}: More tools (content description, then clickable parent): ${describeParent(tools)}`);
      if (tools.kind !== "one") return undefined;
      await tapBox(tools.box, `${label} More tools`, note);
      await pause(1500);
      const sheet = await browser.getPageSource();
      save(`${label}-more-tools-sheet-source.xml`, sheet);
      const encryption = clickableParentOfText(sheet, LABEL_ENCRYPTION);
      note(`${label}: Encryption (exact text, then clickable parent): ${describeParent(encryption)}`);
      if (encryption.kind !== "one") return undefined;
      await tapBox(encryption.box, `${label} Encryption`, note);
      await pause(2000);
      const screen = await browser.getPageSource();
      save(`${label}-encryption-source.xml`, screen);
      await shot(`${label}-encryption.png`);
      return screen;
    };

    /**
     * Opens a protected file from the picker, types the password once into its one password EditText (keycodes), and taps
     * the "OK" submit picked from the same dump (never "Cancel"). Then polls without taps for 8 s. The viewer's dump when
     * the marker shows, or undefined.
     */
    const unlockProtected = async (label: string, file: string): Promise<string | undefined> => {
      await c.resetToHome(10_000, 10_000);
      if (!(await openFromPicker(file, label))) return undefined;
      await pause(3000);
      const prompt = await browser.getPageSource();
      save(`${label}-prompt-source.xml`, prompt);
      save(`${label}-prompt-nodes.txt`, nodeListing(prompt));
      await shot(`${label}-prompt.png`);
      const promptFields = editFieldsByTop(prompt);
      note(`${label}: prompt EditTexts ${JSON.stringify(promptFields.map(describeField))}`);
      const passwordFields = promptFields.filter((f) => f.password);
      const [pwField] = passwordFields;
      if (passwordFields.length !== 1 || pwField === undefined) {
        note(`${label}: stopped, ${String(passwordFields.length)} password EditTexts (exactly one needed)`);
        return undefined;
      }
      await tapBox(pwField.box, `${label} prompt password field`, note);
      typing.started = true;
      await typeByKeys(password);
      await hideKeyboardIfShown(browser, note);
      // The submit button is picked from this same dump (taken after typing): the clickable ancestor of the one "OK" text
      // below the field. "Cancel" is never looked for, so it is never tapped.
      const typedPrompt = await browser.getPageSource();
      save(`${label}-prompt-typed-source.xml`, typedPrompt);
      const submit = promptSubmit(typedPrompt, pwField.box.bottom);
      note(
        `${label}: submit "${PROMPT_SUBMIT_LABEL}" (exact TextView, clickable parent, same dump): ${describeLabel(submit)}`,
      );
      if (submit.kind !== "one") return undefined;
      if (!submit.enabled) {
        note(`${label}: stopped, the submit "${PROMPT_SUBMIT_LABEL}" container is not enabled; not tapped`);
        return undefined;
      }
      await tapBox(submit.box, `${label} submit "${PROMPT_SUBMIT_LABEL}"`, note);

      // Bounded poll after the tap (8 s): no taps. The viewer marker ends it early.
      const started = Date.now();
      let polls = 0;
      let last = typedPrompt;
      let marker = false;
      while (Date.now() - started < 8_000) {
        polls += 1;
        last = await browser.getPageSource();
        marker = viewerMarkerShown(last, shownName(file), VIEWER_PAGE_COUNT);
        if (marker) break;
        await pause(500);
      }
      note(
        `${label}: poll after "${PROMPT_SUBMIT_LABEL}" (no taps, 8 s bound): viewer marker ${String(marker)} for ${shownName(file)} (page count ${VIEWER_PAGE_COUNT}) after ${String(polls)} poll(s)`,
      );
      save(`${label}-after-submit-source.xml`, last);
      // A screenshot only once the typed password field is gone from the screen (judged from this dump); otherwise none.
      if (editFieldsByTop(last).some((f) => f.password)) {
        note(`${label}: no screenshot after typing, the password field is still on the screen`);
      } else {
        await shot(`${label}-after-submit.png`);
      }
      return marker ? last : undefined;
    };

    /** The cache copies made by this run's Print (or Remove): new names only, each one's facts recorded, never its bytes. */
    const recordNewCacheFiles = async (fresh: readonly string[], baseline: readonly string[]): Promise<void> => {
      const added = fresh.filter((f) => !baseline.includes(f));
      note(`new out-* files: ${JSON.stringify(added)}`);
      for (const file of added) {
        const bytes = await pullBytes(`${cache}/${file}`);
        const facts = pdfFacts(bytes, SENTINEL_TEXT);
        note(
          `${file}: size ${String(bytes.length)} bytes, first 8 bytes ${facts.head8}, literal /Encrypt ${yesNo(facts.encryptKey)}, literal %PDF ${yesNo(facts.pdfMagic)}, sentinel ${facts.sentinel ? "found" : "not found"} (bytes not saved)`,
        );
      }
    };

    const probe = async (): Promise<void> => {
      note(`uid: ${(await shell("id -u")).trim()} (adb root not run: it would restart adbd)`);
      const outsBefore = await cacheNames("before");

      const placed = await placeBytes(plain, buildPdf(SENTINEL_TEXT), deviceSh, 10_000);
      if (!placed.listed) throw new Error(`d4: ${plain} was not listed by MediaStore (harness)`);

      // 1. The plain PDF, through the picker, then More tools and Encryption.
      await c.resetToHome(10_000, 10_000);
      if (!(await openFromPicker(plain, "d4 plain"))) return;
      const outcome = await c.waitOutcome(shownName(plain), 12_000);
      note(`d4 plain: viewer outcome ${outcome.kind}`);
      if (outcome.kind !== "viewer") return;
      const viewer = await browser.getPageSource();
      save("viewer-source.xml", viewer);
      await shot("viewer.png");
      const screen0 = await openEncryption(viewer, "plain");
      if (screen0 === undefined) return;

      // 2. The Set password tab: selected or not is recorded from the dump; it is tapped only when not selected.
      const fields0 = editFieldsByTop(screen0);
      note(`d4: Encryption screen EditTexts ${JSON.stringify(fields0.map(describeField))}`);
      const tab = labelledClickable(screen0, LABEL_SET, { maxTop: fields0[0]?.box.top });
      note(`d4: tab "${LABEL_SET}" (above the fields): ${describeLabel(tab)}`);
      if (tab.kind !== "one") return;
      let screen = screen0;
      if (tab.selected) {
        note("d4: the dump shows the tab selected; not tapped");
      } else {
        note("d4: the dump does not show the tab selected (selected=false on its container); tapping its container");
        await tapBox(tab.box, `d4 tab "${LABEL_SET}"`, note);
        await pause(1000);
        screen = await browser.getPageSource();
        save("set-password-tab-after-source.xml", screen);
      }

      // 3. Two password fields (New, Repeat), typed by keycodes; each one's text length is checked, never its text.
      const fields = editFieldsByTop(screen);
      const [first, second, ...extra] = fields;
      if (first === undefined || second === undefined || extra.length > 0 || !first.password || !second.password) {
        note(`d4: stopped, expected exactly two password EditTexts, found ${String(fields.length)}`);
        return;
      }
      if (!first.enabled || !second.enabled) {
        note("d4: stopped, a password field is not enabled");
        return;
      }
      for (const [i, field] of [first, second].entries()) {
        await tapBox(field.box, `d4 field ${String(i + 1)} (instance ${String(field.instance)})`, note);
        typing.started = true;
        await typeByKeys(password);
        await hideKeyboardIfShown(browser, note);
        const after = await browser.getPageSource();
        save(`set-password-typed-${String(i + 1)}-source.xml`, after);
        const length = editFieldsByTop(after).find((f) => f.instance === field.instance)?.textLength;
        note(
          `d4: field ${String(i + 1)} typed by keycodes, text length ${String(length)} (expected 18; value not recorded)`,
        );
      }
      const typedScreen = await browser.getPageSource();
      save("set-password-typed-source.xml", typedScreen);

      // 4. The action: the same label, below the lowest field; exactly one TextView and one clickable container, enabled.
      const lowest = Math.max(first.box.bottom, second.box.bottom);
      const pill = labelledClickable(typedScreen, LABEL_SET, { minTop: lowest });
      note(`d4: action "${LABEL_SET}" (below the fields): ${describeLabel(pill)}`);
      if (pill.kind !== "one") return;
      if (!pill.enabled) {
        note("d4: stopped, the action is not enabled; not tapped");
        return;
      }
      await tapBox(pill.box, `d4 action "${LABEL_SET}"`, note);

      // Bounded poll after the tap: no taps, until the busy text has gone (after it was seen, or 3 s without it) or the
      // foreground changes, or 15 s.
      const started = Date.now();
      let sawBusy = false;
      let polls = 0;
      let ended = "15 s limit reached, busy text still shown";
      for (;;) {
        polls += 1;
        const busy = busyShown(await browser.getPageSource());
        if (busy) sawBusy = true;
        if ((await browser.getCurrentPackage()) !== c.app.appPackage) {
          ended = "foreground changed";
          break;
        }
        if (!busy && (sawBusy || Date.now() - started >= 3000)) {
          ended = sawBusy ? "busy text gone" : "busy text never shown within 3 s";
          break;
        }
        if (Date.now() - started > 15_000) break;
        await pause(500);
      }
      note(
        `d4: poll after the action (no taps, busy text "${BUSY_SETTING_PASSWORD}"): ${ended} after ${String(polls)} poll(s), busy text seen ${String(sawBusy)}`,
      );
      const afterAction = await browser.getPageSource();
      save("set-password-after-source.xml", afterAction);
      await shot("set-password-after.png");
      note(
        `d4: after the action, package ${await browser.getCurrentPackage()}, names ${JSON.stringify(visibleNames(afterAction))}`,
      );

      // 5. Downloads: the protected copy (prefix and *_protected*), with its size.
      const owned = await listDownloads("after the action");
      for (const name of owned) note(`downloads: ${name} size ${String(await downloadSize(name))}`);
      const protectedNames = owned.filter((n) => n.includes("_protected"));
      const [protectedFile] = protectedNames;
      if (protectedFile === undefined || protectedNames.length !== 1) {
        note(`d4: stopped, expected exactly one *_protected file in Downloads, found ${String(protectedNames.length)}`);
        return;
      }

      // 6. Back home, the picker, the password prompt, the viewer, then Print from the viewer's own overflow.
      const opened = await unlockProtected("protected", protectedFile);
      if (opened === undefined) return;
      const more = pickNamedNode(opened, "More options", { clickableOnly: true, band: { maxTop: HEADER_BOTTOM } });
      note(`d4: viewer More options (clickable, top above ${String(HEADER_BOTTOM)}): ${describePick(more)}`);
      if (more.kind !== "one") return;
      await tapBox(more.box, "d4 viewer More options", note);
      await pause(1500);
      const menu = await browser.getPageSource();
      save("print-menu-source.xml", menu);
      const print = clickableParentOfText(menu, LABEL_PRINT);
      note(`d4: Print (exact text, then clickable parent): ${describeParent(print)}`);
      if (print.kind !== "one") return;
      await cacheNames("before print");
      await tapBox(print.box, "d4 Print", note);
      await pause(4000);
      const printed = await browser.getPageSource();
      save("print-screen-source.xml", printed);
      await shot("print-screen.png");
      note(
        `d4: print screen package ${await browser.getCurrentPackage()}, names ${JSON.stringify(visibleNames(printed))} (not driven)`,
      );
      await cacheNames("after print");
      await shell(`am force-stop ${c.app.appPackage}`);
      note("d4: force-stop sent");
      await pause(2000);
      const afterStop = await cacheNames("after force-stop");
      await recordNewCacheFiles(afterStop, outsBefore);

      // 7. Control: the Remove password flow on the protected copy. The protected file is reopened through the picker route
      // (the same route that opened it in step 6, which worked in round 5), the password is typed again.
      const controlOpened = await unlockProtected("control", protectedFile);
      if (controlOpened === undefined) return;
      const controlScreen0 = await openEncryption(controlOpened, "control");
      if (controlScreen0 === undefined) return;
      const controlFields = editFieldsByTop(controlScreen0);
      const removeTab = labelledClickable(controlScreen0, LABEL_REMOVE, { maxTop: controlFields[0]?.box.top });
      note(`control: tab "${LABEL_REMOVE}": ${describeLabel(removeTab)}`);
      if (removeTab.kind !== "one") return;
      let controlScreen = controlScreen0;
      if (!removeTab.selected) {
        await tapBox(removeTab.box, `control tab "${LABEL_REMOVE}"`, note);
        await pause(1000);
        controlScreen = await browser.getPageSource();
        save("control-remove-tab-source.xml", controlScreen);
      }
      const removeAction = labelledClickable(controlScreen, LABEL_REMOVE, { minTop: removeTab.box.bottom });
      note(`control: action "${LABEL_REMOVE}" (below the tab): ${describeLabel(removeAction)}`);
      if (removeAction.kind !== "one") return;
      if (!removeAction.enabled) {
        note("control: stopped, the Remove action is not enabled; not tapped");
        return;
      }
      const downloadsBefore = await listDownloads("before remove");
      const cacheBeforeRemove = await cacheNames("before remove");
      await tapBox(removeAction.box, `control action "${LABEL_REMOVE}"`, note);
      for (let i = 0; i < 30; i += 1) {
        await pause(500);
        const now = await listDownloads("polling after remove");
        if (now.some((n) => !downloadsBefore.includes(n))) break;
      }
      const afterRemove = await browser.getPageSource();
      save("control-after-remove-source.xml", afterRemove);
      await shot("control-after-remove.png");
      const delivered = (await listDownloads("after remove")).filter((n) => !downloadsBefore.includes(n));
      note(`control: Remove delivered to Downloads: ${JSON.stringify(delivered)}`);
      for (const name of delivered) note(`control: ${name} size ${String(await downloadSize(name))}`);
      await cacheNames("after remove");
      await shell(`am force-stop ${c.app.appPackage}`);
      await pause(2000);
      await recordNewCacheFiles(await cacheNames("after remove force-stop"), cacheBeforeRemove);
    };

    /** Removes this run's files in Downloads by prefix (the app's `_protected` names included), then lists again. */
    const cleanup = async (): Promise<void> => {
      const before = ownedByPrefix(lines(await shell(`ls -1A ${DOWNLOAD_DIR} 2>/dev/null; echo`)), prefix);
      for (const name of before.owned) await shell(`rm -f '${DOWNLOAD_DIR}/${name}'`);
      const left = ownedByPrefix(lines(await shell(`ls -1A ${DOWNLOAD_DIR} 2>/dev/null; echo`)), prefix);
      note(
        `cleanup: removed ${String(before.owned.length)} file(s); left ${JSON.stringify(left.owned)}, refused ${JSON.stringify(left.refused)}`,
      );
      if (left.owned.length > 0 || left.refused.length > 0)
        throw new CleanupError(caseId, `probe files left in ${DOWNLOAD_DIR}`);
    };

    try {
      await probe();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      note(`d4: failed: ${message}`);
      try {
        save("fail-source.xml", await browser.getPageSource());
      } catch {
        note("fail: page source not available");
      }
      if (typing.started) note("fail: no screenshot, the password had been typed (a PNG cannot be scrubbed)");
      else await shot("fail.png");
      // The original error is rethrown: no message here is built from a typed value, and the job log is masked.
      throw error;
    } finally {
      await cleanup();
      await c.cleanup(caseId, prefix);
    }
  });
});
