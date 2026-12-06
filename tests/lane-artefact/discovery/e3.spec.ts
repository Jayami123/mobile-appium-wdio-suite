import { browser } from "@wdio/globals";
import { buildDocx } from "../../../src/fixtures/artefact-ooxml.js";
import { buildDocxBomb } from "../../../src/fixtures/artefact-hostile.js";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { DOWNLOAD_DIR, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { snapshot } from "../../../src/mobile/artefact/mediastore.js";
import { classifyOutcome } from "../../../src/mobile/artefact/outcome.js";
import { relaunchWithoutClearing } from "../../../src/mobile/artefact/open.js";
import {
  classifyKillWindow,
  killApp,
  sampleSignature,
  type Sample,
} from "../../../src/mobile/artefact/process-death.js";
import { sentinelName } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

/**
 * Second discovery E3 (temporary): the CI emulator's memory, the time a 16 MiB inflation takes to open (three opens, for the
 * test bound), trim-memory then kill then relaunch (STATE-002), and a kill while Save as writes (KILL-001).
 */
describe("P3-AF discovery e3 (memory facts, 16 MiB open time, trim and kill, kill during save)", () => {
  it("records the memory facts and the 16 MiB open time", async () => {
    const d = new D2("e3a");
    const facts: Record<string, string> = {};
    for (const [key, command] of Object.entries({
      meminfo: "grep -E 'MemTotal|MemFree|MemAvailable|SwapTotal|SwapFree' /proc/meminfo",
      heapsize:
        "getprop dalvik.vm.heapsize; getprop dalvik.vm.heapgrowthlimit; getprop dalvik.vm.heapstartsize; getprop ro.config.low_ram",
      lmkd: "getprop | grep -i -E 'lmk|lowmemory'; cat /proc/pressure/memory 2>&1",
      avd: "getprop ro.kernel.qemu.avd_name; getprop ro.boot.qemu.avd_name; getprop ro.hardware",
    }))
      facts[key] = await shell(command);
    d.json("memory-facts", facts);
    await d.probe("boot", async () => d.boot());
    const timings: Record<string, unknown>[] = [];
    for (let i = 1; i <= 3; i++) {
      if (!d.hasBudget(`16 MiB open ${String(i)}`)) break;
      await d.probe(`16 MiB open ${String(i)}`, async () => {
        const name = sentinelName(d.prefix, `t16-${String(i)}.docx`);
        const { placeBytes } = await import("../../../src/mobile/artefact/files.js");
        await placeBytes(name, buildDocxBomb(16 * 1024 * 1024));
        const { openThroughPicker } = await import("../../../src/mobile/artefact/open.js");
        await openThroughPicker(browser, d.app, d.common, name);
        const started = Date.now();
        let seconds: number | undefined;
        const title = name.replace(/\.[^.]+$/, "");
        while (Date.now() - started < 90_000) {
          const outcome = classifyOutcome(await browser.getPageSource(), title);
          if (outcome.kind === "viewer") {
            seconds = (Date.now() - started) / 1000;
            break;
          }
          await browser.pause(500);
        }
        timings.push({
          run: i,
          secondsToViewerAfterPickerReturn: seconds ?? "not within 90 s",
          alive: await d.alive(),
        });
        await removeFromDownloads(name).catch(() => undefined);
        await d.resetToHome();
      });
    }
    d.json("open-16mib", timings);
    d.save();
  });

  it("records trim-memory, kill and relaunch with an unsaved edit", async () => {
    const d = new D2("e3b");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("trim and kill", async () => {
      const file = await d.open("trim.pdf", buildPdf());
      await d.tap("Edit PDF");
      await browser.pause(2500);
      await d.tap("Add text");
      await browser.pause(1500);
      d.log(`page tap: ${await d.tapPage()}`);
      await browser.pause(2500);
      d.log(`typing: ${await d.typeInFirstField("p3af unsaved")}`);
      await browser.pause(2000);
      await d.look("trim-typed");
      await d.state("typed, unsaved", file.path, before);
      d.log(`trim: ${(await shell(`am send-trim-memory ${d.app.appPackage} RUNNING_CRITICAL`)).trim() || "sent"}`);
      await browser.pause(3000);
      await d.look("trim-after");
      await d.state("after trim", file.path, before);
      const at = await killApp(deviceSh, d.app.appPackage, "kill-9");
      d.log(`kill -9 at ${String(at)}`);
      await browser.pause(2500);
      await relaunchWithoutClearing(browser, d.app, d.log);
      await browser.pause(4000);
      const back = await d.look("trim-after-relaunch");
      d.log(
        `recovery text: ${(back["names"] as string[]).filter((n) => /recover|restore|unsaved|resume|draft/i.test(n)).join(" | ") || "none"}`,
      );
      await d.state("after kill and relaunch", file.path, before);
      await removeFromDownloads(file.name).catch(() => undefined);
    });
    d.save();
  });

  it("records a kill while Save as writes", async () => {
    const d = new D2("e3c");
    await d.probe("boot", async () => d.boot());
    const before = await snapshot(deviceSh);
    await d.probe("kill during save as", async () => {
      const file = await d.open("killsave.docx", buildDocx(["ARTEFACT LANE ONE"]));
      await d.tap("Save as");
      await browser.pause(3000);
      const dialog = await d.look("save-as-dialog");
      const confirm = (dialog["names"] as string[]).find((n) =>
        /^(save|export|ok|create|download|done|confirm)$/i.test(n),
      );
      d.log(`confirm candidate: ${confirm ?? "none"}`);
      const watch = [`${DOWNLOAD_DIR}/`, d.docs];
      const first = await sampleSignature(deviceSh, watch);
      const samples: Sample[] = [{ t: Date.now(), sig: first }];
      if (confirm !== undefined) await d.tap(confirm);
      const tap = Date.now();
      let killAt: number | undefined;
      while (Date.now() - tap < 15_000) {
        const sig = await sampleSignature(deviceSh, watch);
        samples.push({ t: Date.now(), sig });
        if (sig !== first && killAt === undefined) {
          killAt = await killApp(deviceSh, d.app.appPackage, "kill-9");
          d.log(`killed at the first change in the watched paths, ${String(killAt - tap)} ms after the tap`);
          break;
        }
      }
      for (let i = 0; i < 5; i++) samples.push({ t: Date.now(), sig: await sampleSignature(deviceSh, watch) });
      d.json("kill-window", {
        killAt,
        tap,
        window: killAt === undefined ? "no change seen" : classifyKillWindow(samples, killAt),
        changes: samples
          .filter((s, i) => i === 0 || s.sig !== samples[i - 1]?.sig)
          .map((s) => ({ t: s.t - tap, sig: s.sig })),
      });
      await d.state("after kill during save as", file.path, before);
      d.log(
        `listing: ${(await shell(`ls -laA ${DOWNLOAD_DIR} | grep -v "^total"; echo`))
          .trim()
          .split("\n")
          .filter((l) => /p3af|pending|killsave/i.test(l))
          .join(" | ")}`,
      );
      await removeFromDownloads(file.name).catch(() => undefined);
    });
    // Whatever the app left behind that is not ours is only listed here, never deleted.
    d.save();
  });
});
