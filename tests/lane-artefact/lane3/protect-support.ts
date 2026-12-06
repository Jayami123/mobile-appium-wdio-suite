import { existsSync, readFileSync, rmSync } from "node:fs";
import { browser } from "@wdio/globals";
import { DOWNLOAD_DIR, pullBytes } from "../../../src/mobile/artefact/files.js";
import {
  clickableParentOfText,
  describeParent,
  describePick,
  pickNamedNode,
} from "../../../src/mobile/artefact/name-pick.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { visibleNames } from "../../../src/mobile/artefact/nodes.js";
import {
  BUSY_SETTING_PASSWORD,
  busyShown,
  countSecret,
  type CopyFacts,
  type EditField,
  editFieldsByTop,
  type LabelPick,
  labelledClickable,
  OUT_NAME,
  ownedByPrefix,
  pdfFacts,
  PROMPT_SUBMIT_LABEL,
  promptSubmit,
  removableOutNames,
  saveSafe,
  scrubSecret,
} from "../../../src/mobile/artefact/protect.js";
import { CleanupError } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { VIEWER_PAGE_COUNT } from "../../../src/mobile/artefact/screens.js";
import { viewerMarkerShown } from "../../../src/mobile/artefact/viewer.js";
import { rawTags } from "../../../src/mobile/artefact/tools-tabs.js";
import { hideKeyboardIfShown } from "../../../src/mobile/typing.js";
import { typeByKeys } from "../../../src/oracles/adb.js";
import type { CaseRun } from "../lane1/support.js";
import { noter, pause, saveShot, tapBox } from "./support.js";

/**
 * Device-side steps of P3-AF-LEAK-001 (tests/lane-artefact/lane3/leak.spec.ts): the Encryption screen, the protected copy,
 * the unlock of a protected file through the picker, the print from the viewer, and the app cache after a force-stop.
 *
 * Password rules (the reason for the shape of this file):
 * - The password is generated and printed once as `::add-mask::` by the spec before its first use. Every text written to a
 *   file or a note goes through `evidenceFor`, which replaces the password with ***; a text that still holds it is refused.
 * - It is typed with keycodes (`input keyevent`, typeByKeys), not through Appium, so no Appium request carries its characters.
 * - A screenshot is taken only when the page dump taken at that moment shows no password field (`shotWhenClear`).
 * - Every failure is a thrown error with a label, never a silent return. No error message here carries a typed value.
 */

/** Exact labels from strings.xml and the round-4/6 dumps (common_tool_set_password, tool_encryption, msg_print). */
export const LABEL_SET = "Set password";
export const LABEL_ENCRYPTION = "Encryption";
export const LABEL_MORE_TOOLS = "More tools";
export const LABEL_MORE_OPTIONS = "More options";
export const LABEL_PRINT = "Print";
/** The print dialog's package, seen after the Print tap in rounds 4 and 6. */
export const PRINT_SPOOLER = "com.android.printspooler";
/** The viewer's header band bottom edge in pixels: the viewer's own "More options" is the clickable node above it. */
export const HEADER_BOTTOM = 56;
/** The text of the protected copy's name in Downloads: the app appends this to the plain title. */
export const PROTECTED_SUFFIX = "_protected";

export const lines = (out: string): string[] =>
  out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** A file name without its extension, as the viewer's title shows it. */
export const shownName = (file: string): string => file.replace(/\.[^.]+$/, "");

/** A Downloads name in a single-quoted shell word. Only the plain set ownedByPrefix accepts (underscore included) is allowed. */
function downloadPath(name: string): string {
  if (!/^[A-Za-z0-9_. ()-]+$/.test(name)) throw new Error("protect: a Download name outside the plain set (harness)");
  return `'${DOWNLOAD_DIR}/${name}'`;
}

/** One EditText without its text: instance, password flag, enabled flag, bounds, hint and text length only. */
export function describeField(f: EditField): object {
  return {
    instance: f.instance,
    password: f.password,
    enabled: f.enabled,
    bounds: f.bounds,
    hint: f.hint ?? "(no hint attribute)",
    desc: f.desc,
    textLength: f.textLength,
  };
}

/** A label pick as one note line: no match, ambiguous, or the container's bounds and flags. */
export function describeLabel(pick: LabelPick): string {
  if (pick.kind === "none") return "no match, not tapped";
  if (pick.kind === "ambiguous") return `${String(pick.count)} matches, not tapped`;
  return `one match, container ${pick.bounds}, selected ${String(pick.selected)}, enabled ${String(pick.enabled)}`;
}

/** One line per tag with a name, an editable class or a click flag. Text is written only as its length for password fields. */
export function nodeListing(xml: string): string {
  return rawTags(xml)
    .filter(
      (t) =>
        t.attrs["bounds"] !== undefined &&
        (t.cls.includes("EditText") ||
          (t.attrs["text"] ?? "") !== "" ||
          (t.attrs["content-desc"] ?? "") !== "" ||
          t.attrs["clickable"] === "true"),
    )
    .map((t) => {
      const password = t.attrs["password"] === "true";
      const text = password
        ? `<${String((t.attrs["text"] ?? "").length)} chars>`
        : JSON.stringify(t.attrs["text"] ?? "");
      return `${t.cls} text=${text} desc=${JSON.stringify(t.attrs["content-desc"] ?? "")} hint=${t.attrs["hint"] === undefined ? "(none)" : JSON.stringify(t.attrs["hint"])} password=${t.attrs["password"] ?? ""} clickable=${t.attrs["clickable"] ?? ""} bounds=${t.attrs["bounds"] ?? ""}`;
    })
    .join("\n");
}

/** The evidence writers of one case: notes and files are scrubbed of the password; a screenshot needs a clear page. */
export interface Evidence {
  /** A note line in the folder's notes file and in the console, scrubbed. */
  readonly note: (line: string) => void;
  /** A text file in the folder, scrubbed. Refuses (throws) when the scrubbed text still holds the password. */
  readonly save: (file: string, text: string) => void;
  /** A screenshot, taken only when the page dump taken at that moment has no password field. */
  readonly shotWhenClear: (file: string) => Promise<void>;
}

export function evidenceFor(dir: string, secret: string): Evidence {
  const base = noter(dir);
  const note = (line: string): void => {
    base(scrubSecret(line, secret));
  };
  const save = (file: string, text: string): void => {
    saveSafe(dir, file, text, secret);
  };
  const shotWhenClear = async (file: string): Promise<void> => {
    if (editFieldsByTop(await browser.getPageSource()).some((f) => f.password)) {
      note(`${file}: no screenshot, a password field is on the screen`);
      return;
    }
    await saveShot(dir, file, note);
  };
  return { note, save, shotWhenClear };
}

/** Picks a file through the picker and returns the viewer's page source. Any other outcome is a labelled error. */
export async function viewerFromPicker(c: CaseRun, ev: Evidence, file: string, label: string): Promise<string> {
  await openThroughPicker(browser, c.app, c.common, file);
  const outcome = await c.waitOutcome(shownName(file), 12_000);
  if (outcome.kind !== "viewer")
    throw new Error(`${label}: the viewer did not show (outcome ${outcome.kind}) (harness)`);
  const viewer = await browser.getPageSource();
  ev.save(`${label}-viewer-source.xml`, viewer);
  return viewer;
}

/** More tools, then Encryption, from a viewer dump. The Encryption screen's dump. */
export async function openEncryption(ev: Evidence, viewer: string, label: string): Promise<string> {
  const tools = clickableParentOfText(viewer, LABEL_MORE_TOOLS);
  ev.note(`${label}: More tools (content description, then clickable parent): ${describeParent(tools)}`);
  if (tools.kind !== "one") throw new Error(`${label}: More tools is not a single clickable parent (harness)`);
  await tapBox(tools.box, `${label} More tools`, ev.note);
  await pause(1500);
  const sheet = await browser.getPageSource();
  ev.save(`${label}-more-tools-sheet-source.xml`, sheet);
  const encryption = clickableParentOfText(sheet, LABEL_ENCRYPTION);
  ev.note(`${label}: Encryption (exact text, then clickable parent): ${describeParent(encryption)}`);
  if (encryption.kind !== "one") throw new Error(`${label}: Encryption is not a single clickable parent (harness)`);
  await tapBox(encryption.box, `${label} Encryption`, ev.note);
  await pause(2000);
  const screen = await browser.getPageSource();
  ev.save(`${label}-encryption-source.xml`, screen);
  await ev.shotWhenClear(`${label}-encryption.png`);
  return screen;
}

/**
 * The Set password tab, the two password fields (typed by keycodes, each length checked), then the action below them, and
 * a bounded poll (no taps) until the busy text has gone. Each step is picked from the same dump as its tap.
 */
export async function setPassword(ev: Evidence, screen0: string, secret: string, label: string): Promise<void> {
  const fields0 = editFieldsByTop(screen0);
  ev.note(`${label}: Encryption screen EditTexts ${JSON.stringify(fields0.map(describeField))}`);
  const tab = labelledClickable(screen0, LABEL_SET, { maxTop: fields0[0]?.box.top });
  ev.note(`${label}: tab "${LABEL_SET}" (above the fields): ${describeLabel(tab)}`);
  if (tab.kind !== "one") throw new Error(`${label}: the "${LABEL_SET}" tab is not a single container (harness)`);
  if (tab.selected) {
    ev.note(`${label}: the dump shows the tab selected; not tapped`);
  } else {
    ev.note(`${label}: the dump does not show the tab selected; tapping its container`);
    await tapBox(tab.box, `${label} tab "${LABEL_SET}"`, ev.note);
    await pause(1000);
    ev.save(`${label}-set-password-tab-after-source.xml`, await browser.getPageSource());
  }

  const fields = editFieldsByTop(await browser.getPageSource());
  const [first, second, ...extra] = fields;
  if (first === undefined || second === undefined || extra.length > 0 || !first.password || !second.password)
    throw new Error(`${label}: expected exactly two password EditTexts, found ${String(fields.length)} (harness)`);
  if (!first.enabled || !second.enabled) throw new Error(`${label}: a password field is not enabled (harness)`);
  for (const [i, field] of [first, second].entries()) {
    await tapBox(field.box, `${label} field ${String(i + 1)} (instance ${String(field.instance)})`, ev.note);
    await typeByKeys(secret);
    await hideKeyboardIfShown(browser, ev.note);
    const after = await browser.getPageSource();
    ev.save(`${label}-set-password-typed-${String(i + 1)}-source.xml`, after);
    const length = editFieldsByTop(after).find((f) => f.instance === field.instance)?.textLength;
    ev.note(
      `${label}: field ${String(i + 1)} typed by keycodes, text length ${String(length)} (expected ${String(secret.length)}; value not recorded)`,
    );
    if (length !== secret.length)
      throw new Error(`${label}: field ${String(i + 1)} does not hold the typed length (harness)`);
  }
  const typedScreen = await browser.getPageSource();
  ev.save(`${label}-set-password-typed-source.xml`, typedScreen);

  const lowest = Math.max(first.box.bottom, second.box.bottom);
  const action = labelledClickable(typedScreen, LABEL_SET, { minTop: lowest });
  ev.note(`${label}: action "${LABEL_SET}" (below the fields): ${describeLabel(action)}`);
  if (action.kind !== "one") throw new Error(`${label}: the "${LABEL_SET}" action is not a single container (harness)`);
  if (!action.enabled) throw new Error(`${label}: the "${LABEL_SET}" action is not enabled (harness)`);
  await tapBox(action.box, `${label} action "${LABEL_SET}"`, ev.note);

  const started = Date.now();
  let sawBusy = false;
  let polls = 0;
  let ended = "15 s limit reached, busy text still shown";
  for (;;) {
    polls += 1;
    const busy = busyShown(await browser.getPageSource());
    if (busy) sawBusy = true;
    if (!busy && (sawBusy || Date.now() - started >= 3000)) {
      ended = sawBusy ? "busy text gone" : "busy text never shown within 3 s";
      break;
    }
    if (Date.now() - started > 15_000) break;
    await pause(500);
  }
  ev.note(
    `${label}: poll after the action (no taps, busy text "${BUSY_SETTING_PASSWORD}"): ${ended} after ${String(polls)} poll(s), busy text seen ${String(sawBusy)}`,
  );
  const afterAction = await browser.getPageSource();
  ev.save(`${label}-set-password-after-source.xml`, afterAction);
  await ev.shotWhenClear(`${label}-set-password-after.png`);
  ev.note(
    `${label}: after the action, package ${await browser.getCurrentPackage()}, names ${JSON.stringify(visibleNames(afterAction))}`,
  );
}

/** The app's files in Downloads that start with the run prefix, split as ownedByPrefix gives them. */
export async function runFiles(prefix: string): Promise<{ owned: string[]; refused: string[] }> {
  return ownedByPrefix(lines(await deviceSh(`ls -1A ${DOWNLOAD_DIR} 2>/dev/null; echo`)), prefix);
}

/** The one protected copy of this run in Downloads (the `_protected` name), with its size noted. */
export async function protectedFileName(prefix: string, ev: Evidence): Promise<string> {
  const picked = await runFiles(prefix);
  ev.note(`downloads after the action: ${JSON.stringify(picked.owned)}, refused ${JSON.stringify(picked.refused)}`);
  const protectedNames = picked.owned.filter((n) => n.includes(PROTECTED_SUFFIX));
  const [protectedFile] = protectedNames;
  if (protectedFile === undefined || protectedNames.length !== 1 || picked.refused.length > 0)
    throw new Error(
      `expected exactly one ${PROTECTED_SUFFIX} file in Downloads, found ${String(protectedNames.length)} (harness)`,
    );
  const size = (await deviceSh(`stat -c %s ${downloadPath(protectedFile)} 2>/dev/null; echo`)).trim();
  ev.note(`downloads: ${protectedFile} size ${size}`);
  return protectedFile;
}

/**
 * Opens a protected file through the picker, types the password into its one password EditText (keycodes) and taps the
 * "OK" submit picked from the same dump (never "Cancel"). A bounded poll (no taps) then waits for the viewer. Returns the
 * viewer's page source; anything else is a labelled error.
 */
export async function unlockProtected(
  c: CaseRun,
  ev: Evidence,
  file: string,
  secret: string,
  label: string,
): Promise<string> {
  await c.resetToHome(10_000, 10_000);
  await openThroughPicker(browser, c.app, c.common, file);
  await pause(3000);
  const prompt = await browser.getPageSource();
  ev.save(`${label}-prompt-source.xml`, prompt);
  ev.save(`${label}-prompt-nodes.txt`, nodeListing(prompt));
  await ev.shotWhenClear(`${label}-prompt.png`);
  const promptFields = editFieldsByTop(prompt);
  ev.note(`${label}: prompt EditTexts ${JSON.stringify(promptFields.map(describeField))}`);
  const passwordFields = promptFields.filter((f) => f.password);
  const [pwField] = passwordFields;
  if (passwordFields.length !== 1 || pwField === undefined)
    throw new Error(
      `${label}: ${String(passwordFields.length)} password EditTexts on the prompt, exactly one needed (harness)`,
    );
  await tapBox(pwField.box, `${label} prompt password field`, ev.note);
  await typeByKeys(secret);
  await hideKeyboardIfShown(browser, ev.note);
  const typedPrompt = await browser.getPageSource();
  ev.save(`${label}-prompt-typed-source.xml`, typedPrompt);
  const submit = promptSubmit(typedPrompt, pwField.box.bottom);
  ev.note(
    `${label}: submit "${PROMPT_SUBMIT_LABEL}" (exact TextView, clickable parent, same dump): ${describeLabel(submit)}`,
  );
  if (submit.kind !== "one")
    throw new Error(`${label}: the submit "${PROMPT_SUBMIT_LABEL}" is not a single container (harness)`);
  if (!submit.enabled) throw new Error(`${label}: the submit "${PROMPT_SUBMIT_LABEL}" is not enabled (harness)`);
  await tapBox(submit.box, `${label} submit "${PROMPT_SUBMIT_LABEL}"`, ev.note);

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
  ev.note(
    `${label}: poll after "${PROMPT_SUBMIT_LABEL}" (no taps, 8 s bound): viewer marker ${String(marker)} for ${shownName(file)} after ${String(polls)} poll(s)`,
  );
  ev.save(`${label}-after-submit-source.xml`, last);
  await ev.shotWhenClear(`${label}-after-submit.png`);
  if (!marker) throw new Error(`${label}: the viewer did not open after the submit (harness or product; not retried)`);
  return last;
}

/**
 * The viewer's own More options (clickable, above the header band), then Print by its exact text (its clickable parent),
 * then a wait for the print dialog. The dialog must be com.android.printspooler; it is recorded and not driven.
 */
export async function printFromViewer(ev: Evidence, viewer: string, label: string): Promise<void> {
  const more = pickNamedNode(viewer, LABEL_MORE_OPTIONS, { clickableOnly: true, band: { maxTop: HEADER_BOTTOM } });
  ev.note(`${label}: viewer More options (clickable, top above ${String(HEADER_BOTTOM)}): ${describePick(more)}`);
  if (more.kind !== "one") throw new Error(`${label}: More options is not a single clickable node (harness)`);
  await tapBox(more.box, `${label} More options`, ev.note);
  await pause(1500);
  const menu = await browser.getPageSource();
  ev.save(`${label}-print-menu-source.xml`, menu);
  const print = clickableParentOfText(menu, LABEL_PRINT);
  ev.note(`${label}: Print (exact text, then clickable parent): ${describeParent(print)}`);
  if (print.kind !== "one") throw new Error(`${label}: Print is not a single clickable parent (harness)`);
  await tapBox(print.box, `${label} Print`, ev.note);
  await pause(4000);
  const printed = await browser.getPageSource();
  ev.save(`${label}-print-screen-source.xml`, printed);
  await ev.shotWhenClear(`${label}-print-screen.png`);
  const pkg = await browser.getCurrentPackage();
  ev.note(`${label}: print screen package ${pkg}, names ${JSON.stringify(visibleNames(printed))} (not driven)`);
  if (pkg !== PRINT_SPOOLER) throw new Error(`${label}: the print screen is not ${PRINT_SPOOLER} (harness)`);
}

/**
 * The app cache listing: `ls -la` and the out-* names (only those; other cache files are never listed, read or removed).
 * The raw listing is saved scrubbed, so a name can be checked after the run.
 */
export async function listCacheOuts(cache: string, ev: Evidence, label: string): Promise<string[]> {
  const listing = await deviceSh(`ls -la '${cache}' 2>&1; echo "exit=$?"`);
  ev.save(`cache-${label.replace(/\s+/g, "-")}.txt`, listing);
  const names = lines(await deviceSh(`ls -1A '${cache}' 2>/dev/null; echo`)).filter((l) => OUT_NAME.test(l));
  ev.note(`cache ${label}: out-* files ${JSON.stringify(names)}`);
  return names;
}

/** The facts of each named cache file: its bytes are pulled to the host, read, and dropped (never saved). */
export async function copyFactsOf(cache: string, names: readonly string[], sentinel: string): Promise<CopyFacts[]> {
  const out: CopyFacts[] = [];
  for (const name of removableOutNames([...names])) {
    const bytes = await pullBytes(`${cache}/${name}`);
    out.push({ name, size: bytes.length, ...pdfFacts(bytes, sentinel) });
  }
  return out;
}

/**
 * Removes the named cache copies (out-* names this run created; recorded first by the caller), then lists again. A copy that
 * is still there throws a labelled CleanupError, so a later case never sees it.
 */
export async function removeCacheCopies(caseId: string, cache: string, names: readonly string[]): Promise<void> {
  const targets = removableOutNames([...names]);
  for (const name of targets) await deviceSh(`rm -f '${cache}/${name}'`);
  const now = lines(await deviceSh(`ls -1A '${cache}' 2>/dev/null; echo`));
  const left = targets.filter((name) => now.includes(name));
  if (left.length > 0) throw new CleanupError(caseId, `cache copies left in ${cache}: ${left.join(", ")}`);
}

/**
 * The leak check of the run's own Downloads files: removes every file with the run prefix (the `_protected` names included,
 * which the shared cleanup ignores) and throws when any such file remains. Never swallows a failure.
 */
export async function removeRunFiles(caseId: string, prefix: string, ev: Evidence): Promise<void> {
  const before = await runFiles(prefix);
  for (const name of before.owned) await deviceSh(`rm -f ${downloadPath(name)}`);
  const left = await runFiles(prefix);
  ev.note(
    `cleanup: removed ${String(before.owned.length)} file(s); left ${JSON.stringify(left.owned)}, refused ${JSON.stringify(left.refused)}`,
  );
  if (left.owned.length > 0 || left.refused.length > 0)
    throw new CleanupError(caseId, "run files left in Downloads (the run prefix)");
}

/** Records a failure without a password on screen: the page source (scrubbed) and a screenshot only on a clear page. */
export async function recordFailure(ev: Evidence, error: unknown): Promise<void> {
  const message = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error";
  ev.note(`failed: ${message}`);
  try {
    ev.save("fail-source.xml", await browser.getPageSource());
  } catch {
    ev.note("fail: page source not available");
  }
  await ev.shotWhenClear("fail.png").catch(() => {
    ev.note("fail: screenshot not available");
  });
}

/**
 * After the spec: the Appium server log is checked for the password by count only. A log that holds it is removed, so it is
 * never uploaded. The count and the decision are noted; the password never is.
 */
export function checkAppiumLog(logPath: string, secret: string, note: (line: string) => void): void {
  if (!existsSync(logPath)) {
    note("appium-server.log: not present, nothing to check");
    return;
  }
  const count = countSecret(readFileSync(logPath), secret);
  note(`appium-server.log: the secret occurs ${String(count)} time(s) (count only)`);
  if (count > 0) {
    rmSync(logPath);
    note("appium-server.log: removed before upload, because it held the secret");
  }
}
