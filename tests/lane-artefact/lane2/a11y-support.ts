import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { type AllowEntry } from "../../../src/mobile/artefact/a11y-gate.js";
import { auditScreen, type AuditResult } from "../../../src/mobile/artefact/audit.js";
import { placeBytes } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker, type PickerLimits } from "../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { shell } from "../../../src/oracles/adb.js";
import { namesNow, tapByName } from "../lane1/edit-support.js";
import type { CaseRun } from "../lane1/support.js";

/**
 * The four screens of P3-AF-A11Y-001 and A11Y-002, frozen in lane 2 discovery h2 (run 47637318033, `h2-scale*-*.xml` and `h2a/h2b-audits-*.json`): home, the Create sheet
 * (the `Create` button), Settings (`More options`, then `Settings`) and the viewer (a PDF through the picker). The viewer keeps the home nodes in the tree under it, so it is
 * audited from the sibling subtree that holds its `Back` button (`scopeAnchor`).
 */
export type ScreenName = "home" | "create-sheet" | "settings" | "viewer";
export const SCREENS: readonly ScreenName[] = ["home", "create-sheet", "settings", "viewer"];

/**
 * The known findings, each naming a filed finding (docs/findings/P3-AF-BUG-003-controls-without-names-or-below-48-dp.md). Measured at font scale 1.0 on the 320x640 / 160 dpi
 * CI screen (so 1 dp is 1 px): unnamed interactive nodes (the Create sheet's full-screen scrim; the unlabelled switch beside `Haptic feedback` in Settings) and named targets
 * below 48 dp (the four home tabs are 46 dp high; the viewer's `Back` is 42 dp wide and its `Draw` 35 dp wide).
 */
export const ALLOWLIST: readonly AllowEntry[] = [
  { screen: "create-sheet", kind: "unnamed", finding: "P3-AF-BUG-003", match: "[0,0][320,640]" },
  { screen: "settings", kind: "unnamed", finding: "P3-AF-BUG-003", match: "[224,455][288,503]" },
  { screen: "home", kind: "small", finding: "P3-AF-BUG-003", match: "All" },
  { screen: "home", kind: "small", finding: "P3-AF-BUG-003", match: "Notes" },
  { screen: "home", kind: "small", finding: "P3-AF-BUG-003", match: "To-Do" },
  { screen: "home", kind: "small", finding: "P3-AF-BUG-003", match: "PDFs" },
  { screen: "viewer", kind: "small", finding: "P3-AF-BUG-003", match: "Back" },
  { screen: "viewer", kind: "small", finding: "P3-AF-BUG-003", match: "Draw" },
];

const LIMITS: PickerLimits = { create: 6_000, openFile: 6_000, picker: 8_000, recent: 6_000, back: 8_000 };

export interface Reached {
  readonly name: string | undefined;
  readonly audit: AuditResult;
  readonly density: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Navigates to one screen and audits it. Wait limits (seconds): home 20 (reset); the Create sheet 20 + 6; Settings 20 + 6 + 6; the viewer 20 + placing 10 + picker route 34 + `Back` 6.
 * Writes the dump to the run folder. Returns the file name for the viewer (the caller removes it).
 */
export async function reach(c: CaseRun, screen: ScreenName, tag: string): Promise<Reached> {
  await c.resetToHome(10_000, 10_000);
  let name: string | undefined;
  if (screen === "create-sheet") {
    await tapByName("Create", 6_000);
    await waitReady(browser, async () => (await namesNow()).includes("Open file") || undefined, {
      what: "the Create sheet",
      timeoutMs: 6_000,
    });
  } else if (screen === "settings") {
    await tapByName("More options", 6_000);
    await tapByName("Settings", 6_000);
    await waitReady(browser, async () => (await namesNow()).includes("PERSONALIZATION") || undefined, {
      what: "Settings",
      timeoutMs: 6_000,
    });
  } else if (screen === "viewer") {
    name = sentinelName(sentinelPrefix(c.runId, "P3-AF-A11Y"), `${tag}.pdf`);
    await placeBytes(name, buildPdf(), deviceSh, 10_000);
    await openThroughPicker(browser, c.app, c.common, name, LIMITS);
    await waitReady(browser, async () => (await namesNow()).includes("Back") || undefined, {
      what: "the viewer's Back",
      timeoutMs: 6_000,
    });
  }
  const density = Number(/(\d+)\s*$/.exec(await shell("wm density"))?.[1] ?? "0");
  const size = /(\d+)x(\d+)/.exec(await shell("wm size"));
  const width = Number(size?.[1] ?? "0");
  const height = Number(size?.[2] ?? "0");
  const xml = await browser.getPageSource();
  writeFileSync(join(process.cwd(), "artifacts", "artefact", "run", `a11y-${tag}-${screen}.xml`), xml, "utf8");
  const audit = auditScreen(xml, {
    appPackage: c.app.appPackage,
    densityDpi: density,
    width,
    height,
    ...(screen === "viewer" ? { scopeAnchor: "Back" } : {}),
  });
  c.log(
    `a11y ${tag} ${screen}: density ${String(density)}, display ${String(width)}x${String(height)}, interactive ${String(audit.interactive)}, unnamed (merged) ${String(audit.unnamedMerged.length)}, unnamed (strict only) ${String(audit.unnamedStrict.length - audit.unnamedMerged.length)}, below 48 dp ${String(audit.small.length)}, outside the display ${String(audit.outside.length)}`,
  );
  return { name, audit, density, width, height };
}
