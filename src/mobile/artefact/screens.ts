import { FIXTURE_NAME } from "../../fixtures/artefact-pdf.js";
import { permissionDialog, type InterruptHandler } from "../settle.js";
import { byDescription, byText } from "./nodes.js";

/**
 * Artefact v3.0.0-beta.11 is a Compose app with no resource ids or test tags, so every selector is an exact text or an
 * exact accessible name. Evidence is in docs/evidence/p3-af-smoke.md; the dump names below are in the CI artifacts of
 * run 47558585880 (first discovery) and run 47560611823 (second discovery), folder `artefact/run/`.
 */
export const AF = {
  /** Home screen: a View with the description `Create` (003-after-overlays.xml). Its click lands on the parent. */
  create: byDescription("Create"),
  /** The Create sheet entry: a TextView with the text `Open file` (007-home-tap-4.xml, run 47558585880). */
  openFile: byText("Open file"),
  /** In DocumentsUI Recent, the item whose text is the file name (names in screens.json `picker-1`, run 47560611823). */
  fixture: byText(FIXTURE_NAME),
} as const;

/**
 * The viewer marker is BOTH texts, the title directly above the page count (006-viewer-12s.xml, run 47560611823).
 * Neither is on the refusal screen. They are not selectors: the title text can also be a home entry under the viewer
 * (run 47563998999), so the check is `viewerMarkerShown` in viewer.ts, which uses their geometry.
 */
export const VIEWER_TITLE = FIXTURE_NAME.replace(/\.pdf$/, "");
export const VIEWER_PAGE_COUNT = "Page 1 of 1";

/**
 * The system picker. Observed with `pm list packages` and as the foreground package after `Open file`
 * (run 47560611823, actions.log `picker-1: package com.android.documentsui`).
 */
export const DOCUMENTS_UI = "com.android.documentsui";

/** Welcome screen: a TextView `Skip` (002-overlay-af-welcome-skip.xml). It fired in both discovery runs. */
const welcomeSkip: InterruptHandler = {
  id: "af-welcome-skip",
  present: async (browser) => browser.$(byText("Skip")).isExisting(),
  handle: async (browser) => {
    await browser.$(byText("Skip")).click();
  },
};

/** Both handlers are optional: a handler fires only when its overlay is on screen and nothing fails when it is not. */
export const AF_HANDLERS: readonly InterruptHandler[] = [permissionDialog, welcomeSkip];
