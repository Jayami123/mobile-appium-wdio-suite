import { browser } from "@wdio/globals";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { buildDocxBomb } from "../../../src/fixtures/artefact-hostile.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { classifyOutcome } from "../../../src/mobile/artefact/outcome.js";
import { killApp, sampleSignature } from "../../../src/mobile/artefact/process-death.js";
import { sentinelName } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitForeground } from "../../../src/mobile/artefact/open.js";
import { shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

/** Third discovery G3 (temporary): the 8 MiB control (three opens), STATE-002 through the system process-death path, a kill during Export as PDF. */
describe("P3-AF discovery g3 (8 MiB open time, system death, kill during export)", () => {
  it("measures the 8 MiB inflation three times", async () => {
    const d = new D2("g3a");
    await d.probe("boot", async () => d.boot());
    const timings: Record<string, unknown>[] = [];
    for (let i = 1; i <= 3; i++) {
      if (!d.hasBudget(`8 MiB open ${String(i)}`)) break;
      await d.probe(`8 MiB open ${String(i)}`, async () => {
        const name = sentinelName(d.prefix, `t8-${String(i)}.docx`);
        await placeBytes(name, buildDocxBomb(8 * 1024 * 1024));
        const caseClock = Date.now();
        await openThroughPicker(browser, d.app, d.common, name);
        const afterPicker = Date.now();
        const title = name.replace(/\.[^.]+$/, "");
        let viewerAt: number | undefined;
        while (Date.now() - afterPicker < 90_000) {
          if (classifyOutcome(await browser.getPageSource(), title).kind === "viewer") {
            viewerAt = Date.now();
            break;
          }
          await browser.pause(500);
        }
        const top = await shell(`top -b -n 1 | grep -i clearpdf | head -3`);
        timings.push({
          run: i,
          secondsFromCaseClock: viewerAt === undefined ? "not within 90 s" : (viewerAt - caseClock) / 1000,
          secondsAfterPickerReturned: viewerAt === undefined ? "not within 90 s" : (viewerAt - afterPicker) / 1000,
          alive: await d.alive(),
          top: top.trim(),
        });
        await removeFromDownloads(name).catch(() => undefined);
        await d.resetToHome();
      });
    }
    d.json("open-8mib", timings);
    d.save();
  });

  it("records STATE-002 through the system process-death path", async () => {
    const d = new D2("g3b");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("background, am kill, recents", async () => {
      const file = await d.open("sysdeath.pdf", buildPdf());
      await d.tap("Edit PDF");
      await browser.pause(2500);
      await d.tap("Add text");
      await browser.pause(1500);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      d.log(`typing: ${await d.typeInFirstField("p3af unsaved sysdeath")}`);
      await browser.pause(1500);
      await d.look("sysdeath-typed");
      await d.state("typed, unsaved", file.path, before);
      await shell("input keyevent 3");
      await browser.pause(3000);
      d.log(
        `am kill: ${(await shell(`am kill ${d.app.appPackage}`)).trim() || "sent"}; alive after: ${String(await d.alive())}`,
      );
      await browser.pause(2000);
      await shell("input keyevent 187");
      await browser.pause(3500);
      const recents = await d.look("sysdeath-recents");
      d.log(
        `recents: package ${String(recents["pkg"])}; names ${(recents["names"] as string[]).slice(0, 12).join(" | ")}`,
      );
      for (const card of ["Artefact", "Artefact, Not responding", d.app.appPackage]) {
        if (await d.tap(card)) {
          d.log(`tapped the recents card ${card}`);
          break;
        }
      }
      await waitForeground(browser, d.app.appPackage, "app from recents", 30_000).catch(() => {
        d.log("the app did not come to the foreground from recents");
      });
      await browser.pause(4500);
      const back = await d.look("sysdeath-restored");
      d.log(
        `after recents: package ${String(back["pkg"])}; edit fields ${String(back["fields"])}; names ${(back["names"] as string[]).slice(0, 14).join(" | ")}`,
      );
      const typedBack = (back["names"] as string[]).filter((n) => /p3af unsaved sysdeath/.test(n));
      d.log(
        `typed text after the system death: ${typedBack.length > 0 ? `PRESENT (${typedBack.join(" | ")})` : "ABSENT"}`,
      );
      await d.state("after system death and recents", file.path, before);
    });
    d.save();
  });

  it("records a kill during Export as PDF", async () => {
    const d = new D2("g3c");
    await d.probe("boot", async () => d.boot());
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (!d.hasBudget(`kill during export ${String(attempt)}`)) break;
      await d.probe(`kill during export ${String(attempt)}`, async () => {
        await d.resetToHome();
        const file = await d.open(`killexp${String(attempt)}.docx`, buildDocx(["ARTEFACT LANE ONE"]));
        const before = await snapshot(deviceSh);
        const watch = [`${DOWNLOAD_DIR}/`];
        const first = await sampleSignature(deviceSh, watch);
        d.log(`Export as PDF: ${String(await d.tap("Export as PDF"))}`);
        const tap = Date.now();
        let changedAt: number | undefined;
        let killAt: number | undefined;
        const samples: { t: number; sig: string }[] = [];
        while (Date.now() - tap < 12_000) {
          const sig = await sampleSignature(deviceSh, watch);
          samples.push({ t: Date.now() - tap, sig });
          if (sig !== first && changedAt === undefined) {
            changedAt = Date.now() - tap;
            killAt = (await killApp(deviceSh, d.app.appPackage, "kill-9")) - tap;
            break;
          }
        }
        d.log(
          `first change in Downloads ${changedAt === undefined ? "never" : `${String(changedAt)} ms`} after the tap; killed at ${killAt === undefined ? "never" : `${String(killAt)} ms`}`,
        );
        await browser.pause(3000);
        const listing = (await shell(`ls -laA ${DOWNLOAD_DIR} | grep -i -E "p3af|pending|trashed"; echo`))
          .trim()
          .split("\n");
        d.records.push({
          killExport: attempt,
          firstChangeMs: changedAt,
          killAtMs: killAt,
          samples: samples.length,
          listing,
        });
        d.log(`Downloads after the kill: ${listing.join(" | ")}`);
        await d.state(`after kill during export ${String(attempt)}`, file.path, before);
        await removeFromDownloads(file.name).catch(() => undefined);
      });
    }
    d.save();
  });
});
