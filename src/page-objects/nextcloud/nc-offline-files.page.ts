import type { Browser } from "webdriverio";
import type { Evidence } from "../../fixtures/evidence.js";
import { shell, tap } from "../../oracles/adb.js";

/**
 * Nextcloud file list, upload entry and row locator for the Lane 1 (nc-offline-sync) cases. Every selector below was
 * observed in an artifact of a real emulator run (the run id and artifact are named next to it). Nothing here was
 * guessed. Weak selectors (screen coordinates) are listed in docs/evidence/lane1-nc-offline-sync.md with the reason and
 * the mitigation.
 *
 * Evidence artifacts live in the probe branch's CI runs (probe PR #3, chore/2026-11-29-p3-lane1-live-probe).
 */

/** Floating action button on the file list (desc "Add or upload"). Run 46197332805, artifact p3-lane1-probe-round4-46197332805. */
export const FAB_RESOURCE_ID = "com.nextcloud.client:id/fab_main";
/** FAB menu items. Run 46198567559, artifact p3-lane1-probe-round6-46198567559 (nodes-upload-files-*.json). */
export const MENU_UPLOAD_FILES_ID = "com.nextcloud.client:id/menu_upload_files";
export const MENU_UPLOAD_FROM_APP_ID = "com.nextcloud.client:id/menu_upload_from_app";
/** Row name text. Run 46199144167 artifact p3-lane1-probe-round7-46199144167 (nodes-file-list-seed-row.json): the list rows
 * use the capital-F id; the lowercase "filename" id is the recommended-thumbnail row (a wrong match in round 7). */
export const ROW_NAME_RESOURCE_ID = "com.nextcloud.client:id/Filename";
/** Per-row overflow button. Run 46199668235, artifact p3-lane1-probe-round8-46199668235 (nodes-longpress-menu.json). */
export const ROW_OVERFLOW_DESC = "More menu";
/** Back-to-the-list button on the search and sub-screens. Run 46198567559 (nodes-before-leave-search). */
export const NAVIGATE_UP_DESC = "Navigate up";

/** Permission dialogs cleared by observed id. Runs 46196757442 (artifact p3-lane1-probe-round3-46196757442) and 46197332805. */
export const NOTIFICATION_DENY_ID = "com.android.permissioncontroller:id/permission_deny_button";
export const STORAGE_DONT_ASK_ID = "android:id/button3";
/** Storage prompt on the local browser. Run 46198567559 (nodes-upload-files-after-tap.json). */
export const STORAGE_MEDIA_READ_ONLY_ID = "com.nextcloud.client:id/mediaReadOnly";
export const STORAGE_ALL_FILES_ID = "com.nextcloud.client:id/allFilesAccess";

/** The notification prompt has a second deny button on some launches (run 46239426061, drop/001-no-fab.xml). */
export const NOTIFICATION_DENY_AND_DONT_ASK_ID =
  "com.android.permissioncontroller:id/permission_deny_and_dont_ask_again_button";

const PERMISSION_DENY_IDS = [NOTIFICATION_DENY_ID, NOTIFICATION_DENY_AND_DONT_ASK_ID, STORAGE_DONT_ASK_ID] as const;

function byResourceId(id: string): string {
  return `android=new UiSelector().resourceId("${id}")`;
}

/** The seeded row by its name, with the capital-F Filename id. Never a text search: search returned no rows (run 46198567559). */
export function rowLocator(name: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error("rowLocator: the name has characters outside the safe set");
  return `android=new UiSelector().resourceId("${ROW_NAME_RESOURCE_ID}").text("${name}")`;
}

/**
 * Clears the permission dialogs seen after login (round 3: notification, then storage). Each dialog is cleared by an
 * observed resource id found in a fresh page source. At most four attempts; the count is returned for the evidence.
 */
export async function dismissPermissionDialogs(driver: Browser, ev: Evidence): Promise<number> {
  let cleared = 0;
  for (let i = 0; i < 4; i += 1) {
    const source = await driver.getPageSource();
    const id = PERMISSION_DENY_IDS.find((candidate) => source.includes(`resource-id="${candidate}"`));
    if (id === undefined) break;
    await driver.$(byResourceId(id)).click();
    ev.log(`dismissed permission dialog by resource id ${id}`);
    cleared += 1;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return cleared;
}

/**
 * Scrolls to the top of the list (pull to refresh). The FAB is hidden while the list is scrolled down (run 46199144167),
 * so every FAB step starts here. Weak selector: the swipe is a screen coordinate on the 320x640 emulator. Mitigation:
 * the caller asserts the FAB is present afterwards.
 */
export async function scrollToTop(): Promise<void> {
  await shell("input swipe 160 200 160 480 400");
  await new Promise((r) => setTimeout(r, 2500));
}

/** Scrolls down one step, looking for a row. Weak selector: screen coordinates (320x640). */
export async function scrollDownOnce(): Promise<void> {
  await shell("input swipe 160 500 160 220 400");
  await new Promise((r) => setTimeout(r, 1500));
}

/** Opens the FAB and taps "Upload files" by its resource id (run 46198567559). The caller takes the evidence capture. */
export async function openUploadFilesFromFab(driver: Browser, ev: Evidence): Promise<void> {
  await scrollToTop();
  ev.log("FAB: scrolled to the top (the FAB hides while scrolled down)");
  await driver.$(byResourceId(FAB_RESOURCE_ID)).click();
  await new Promise((r) => setTimeout(r, 1500));
  await driver.$(byResourceId(MENU_UPLOAD_FILES_ID)).click();
  ev.log("FAB: tapped menu_upload_files (resource id)");
}

/** Opens the FAB and taps "Upload content from other apps" by its resource id (run 46198567559). */
export async function openUploadFromOtherAppsFromFab(driver: Browser, ev: Evidence): Promise<void> {
  await scrollToTop();
  await driver.$(byResourceId(FAB_RESOURCE_ID)).click();
  await new Promise((r) => setTimeout(r, 1500));
  await driver.$(byResourceId(MENU_UPLOAD_FROM_APP_ID)).click();
  ev.log("FAB: tapped menu_upload_from_app (resource id)");
}

/** Leaves a sub-screen by its "Navigate up" description (run 46198567559). */
export async function navigateUp(driver: Browser): Promise<void> {
  await driver.$(`android=new UiSelector().description("${NAVIGATE_UP_DESC}")`).click();
}

/**
 * Taps the overflow button on the row that holds the given centre (x, y) on the list. Weak selector: the caller passes
 * the row's bounds from a dump taken just before the tap (run 46199668235). Used only where no resource id reaches the
 * per-row overflow button; the caller records the tap in the evidence.
 */
export async function tapAt(x: number, y: number): Promise<void> {
  if (!Number.isInteger(x) || !Number.isInteger(y)) throw new Error("tapAt: coordinates must be integers");
  await tap(x, y);
}

/** Upload picker (the app's own local browser, opened by "Upload files"). Run 46227877940, artifact p3-lane1-probe-round9-46227877940 (nodes-upload-after-pick.json): folder and file rows use the capital-F Filename id. */
export const PICKER_ROW_ID = "com.nextcloud.client:id/Filename";
/** Upload confirm button. Run 46227877940, artifact p3-lane1-probe-round9-46227877940 (nodes-upload-after-pick.json). */
export const UPLOAD_CONFIRM_ID = "com.nextcloud.client:id/upload_files_btn_upload";

function pickerRow(text: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(text)) throw new Error("pickerRow: the text has characters outside the safe set");
  return `android=new UiSelector().resourceId("${PICKER_ROW_ID}").text("${text}")`;
}

/** Opens the Download folder in the local browser by its row text (round 9 and round 10 runs). */
export async function openDownloadFolderInPicker(driver: Browser, ev: Evidence): Promise<void> {
  await driver.$(pickerRow("Download")).click();
  ev.log("picker: opened Download (row id Filename, text from dump)");
  await new Promise((r) => setTimeout(r, 1500));
}

/** Selects the file row by its exact name in the picker (round 9 and round 10 runs). */
export async function pickFileInFolder(driver: Browser, ev: Evidence, name: string): Promise<void> {
  await driver.$(pickerRow(name)).click();
  ev.log("picker: selected the file row by its exact name");
  await new Promise((r) => setTimeout(r, 1500));
}

/** Taps the upload button. The caller asserts it exists first. */
export async function confirmUpload(driver: Browser, ev: Evidence): Promise<void> {
  const button = await driver.$(`android=new UiSelector().resourceId("${UPLOAD_CONFIRM_ID}")`);
  if (!(await button.isExisting())) throw new Error("upload: the upload button is not on screen");
  await button.click();
  ev.log("upload: tapped the upload button (resource id)");
}
