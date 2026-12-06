import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { auditScreen } from "../../../src/mobile/artefact/audit.js";
import { DeviceState } from "../../../src/mobile/artefact/device-state.js";
import { removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

/**
 * Lane 2 discovery H2 (temporary): the screens for A11Y-001 and A11Y-002 (home, the Create sheet, the viewer, Settings and how it is reached), audited with
 * merged and strict names, target sizes in dp and the display bounds, at font scale 1.0 and at 2.0. Dumps are saved for every screen.
 */
async function screens(d: D2, tag: string): Promise<void> {
  const density = Number(/(\d+)\s*$/.exec(await shell("wm density"))?.[1] ?? "160");
  const size = /(\d+)x(\d+)/.exec(await shell("wm size"));
  const width = Number(size?.[1] ?? "320");
  const height = Number(size?.[2] ?? "640");
  const audits: Record<string, unknown> = { density, width, height };
  const audit = async (label: string): Promise<void> => {
    await browser.pause(2000);
    await d.look(`${tag}-${label}`);
    const xml = await browser.getPageSource();
    writeFileSync(join(d.dir, `h2-${tag}-${label}.xml`), xml, "utf8");
    const result = auditScreen(xml, { appPackage: d.app.appPackage, densityDpi: density, width, height });
    audits[label] = {
      interactive: result.interactive,
      unnamedMerged: result.unnamedMerged,
      unnamedStrict: result.unnamedStrict.length,
      small: result.small,
      outside: result.outside,
      items: result.items,
    };
    d.log(
      `${tag} ${label}: interactive ${String(result.interactive)}, unnamed merged ${String(result.unnamedMerged.length)}, unnamed strict ${String(result.unnamedStrict.length)}, small ${String(result.small.length)}, outside ${String(result.outside.length)}`,
    );
  };
  await d.probe(`${tag} home`, async () => {
    await d.resetToHome();
    await audit("home");
  });
  await d.probe(`${tag} create sheet`, async () => {
    await d.resetToHome();
    d.log(`Create: ${String(await d.tap("Create"))}`);
    await audit("create-sheet");
  });
  await d.probe(`${tag} settings`, async () => {
    await d.resetToHome();
    d.log(`More options: ${String(await d.tap("More options"))}`);
    await browser.pause(2000);
    const menu = await d.look(`${tag}-more-options`);
    d.log(`More options menu: ${(menu["names"] as string[]).slice(0, 18).join(" | ")}`);
    const settings = (menu["names"] as string[]).find((n) => /^(settings|preferences)$/i.test(n));
    d.log(`Settings entry: ${settings ?? "none"}`);
    if (settings !== undefined) {
      await d.tap(settings);
      await audit("settings");
    }
  });
  await d.probe(`${tag} viewer`, async () => {
    await d.resetToHome();
    const file = await d.open(`a11y-${tag}.pdf`, buildPdf());
    await audit("viewer");
    await removeFromDownloads(file.name).catch(() => undefined);
  });
  d.json(`audits-${tag}`, audits);
}

describe("P3-AF lane 2 discovery h2 (accessibility screens, font scale 1.0 and 2.0)", () => {
  it("audits the four screens at font scale 1.0", async () => {
    const d = new D2("h2a");
    await d.probe("boot", async () => d.boot());
    await screens(d, "scale1");
    d.save();
  });

  it("audits the four screens at font scale 2.0 and restores the scale", async () => {
    const d = new D2("h2b");
    const state = new DeviceState(deviceSh);
    try {
      await state.setFontScale(2);
      await d.probe("boot", async () => d.boot());
      await screens(d, "scale2");
    } finally {
      await state.restoreAll();
    }
    d.save();
  });
});
