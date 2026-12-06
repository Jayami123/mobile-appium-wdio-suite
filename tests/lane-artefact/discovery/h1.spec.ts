import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildPdf } from "../../../src/fixtures/artefact-pdf.js";
import { aapt2, badgingPermissions, exportedSet, parseManifestComponents } from "../../../src/mobile/artefact/aapt.js";
import { classifyDeath } from "../../../src/mobile/artefact/death.js";
import {
  startOutcome,
  mistypedStarts,
  oversizedStart,
  plainStart,
  type HostileIntent,
} from "../../../src/mobile/artefact/exported.js";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import {
  backupDisabled,
  packageFlags,
  packageUserId,
  requestedPermissions,
} from "../../../src/mobile/artefact/package-dump.js";
import { removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { parseProcNet } from "../../../src/mobile/artefact/sockets.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { adb, dumpLogcat, shell } from "../../../src/oracles/adb.js";
import { D2 } from "./common.js";

const apkPath = (): string => {
  const pins = JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
    apps: { artefact: { assetName: string } };
  };
  return join(process.cwd(), ".cache", "apks", pins.apps.artefact.assetName);
};

/** Lane 2 discovery H1 (temporary): the APK's merged manifest and permissions, the installed package, hostile intents on each exported component, sockets, data at rest. */
describe("P3-AF lane 2 discovery h1 (manifest, exported intents, network, data at rest)", () => {
  it("records the merged manifest, badging and the installed package", async () => {
    const d = new D2("h1a");
    const apk = apkPath();
    await d.probe("aapt2", async () => {
      await Promise.resolve();
      const badging = aapt2(["dump", "badging", apk]);
      const xmltree = aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", apk]);
      writeFileSync(join(d.dir, "h1a-badging.txt"), badging, "utf8");
      writeFileSync(join(d.dir, "h1a-xmltree.txt"), xmltree, "utf8");
      const components = parseManifestComponents(xmltree, d.app.appPackage);
      d.json("components", {
        all: components,
        exported: exportedSet(components),
        badgingPermissions: badgingPermissions(badging),
      });
      d.log(
        `exported by the merged manifest (${String(exportedSet(components).length)}): ${exportedSet(components).join(" | ")}`,
      );
      d.log(`components in the manifest: ${String(components.length)}`);
    });
    await d.probe("dumpsys package", async () => {
      const dump = await shell(`dumpsys package ${d.app.appPackage}`);
      writeFileSync(join(d.dir, "h1a-dumpsys-package.txt"), dump, "utf8");
      d.json("package", {
        requested: requestedPermissions(dump),
        flags: packageFlags(dump),
        userId: packageUserId(dump),
        backupDisabled: backupDisabled(dump),
      });
      d.log(
        `requested permissions: ${requestedPermissions(dump).join(" | ")}; flags: ${packageFlags(dump).join(" ")}; backup disabled: ${String(backupDisabled(dump))}`,
      );
    });
    d.save();
  });

  it("drives each exported component with null, oversized and mistyped extras", async () => {
    const d = new D2("h1b");
    const components = parseManifestComponents(
      aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", apkPath()]),
      d.app.appPackage,
    );
    const exported = components.filter((c) => (c.exported === undefined ? c.hasIntentFilter : c.exported));
    await d.probe("boot", async () => d.boot());
    const results: Record<string, unknown>[] = [];
    for (const c of exported) {
      const action = c.actions.find((a) => /SEND$|VIEW$|CONFIGURE$/.test(a));
      const intents: HostileIntent[] = [
        plainStart(d.app.appPackage, c.name, action),
        oversizedStart(d.app.appPackage, c.name, "android.intent.extra.TEXT", 64 * 1024, action),
        oversizedStart(d.app.appPackage, c.name, "android.intent.extra.TEXT", 400 * 1024, action),
        ...mistypedStarts(d.app.appPackage, c.name, "android.intent.extra.STREAM", action),
        ...mistypedStarts(d.app.appPackage, c.name, "appWidgetId", action).slice(1, 2),
      ];
      for (const intent of intents) {
        if (!d.hasBudget(`${c.name} ${intent.label}`)) break;
        await d.probe(`${c.name} ${intent.label}`, async () => {
          await adb(["logcat", "-b", "all", "-c"]);
          const output = await shell(intent.command).catch(
            (error: unknown) => `sender failure: ${error instanceof Error ? error.message : "error"}`,
          );
          await browser.pause(3500);
          const seen = await d.look(`h1b-${c.name.split(".").at(-1) ?? "c"}`);
          const log = (await dumpLogcat()).toString("utf8");
          const events = (
            await adb(["logcat", "-b", "crash", "-b", "events", "-d"]).catch(() => Buffer.alloc(0))
          ).toString("utf8");
          results.push({
            component: c.name,
            label: intent.label,
            am: output.trim().replace(/\s+/g, " ").slice(0, 200),
            outcome: startOutcome(output),
            foreground: seen["pkg"],
            names: (seen["names"] as string[]).slice(0, 8),
            alive: await d.alive(),
            crash: classifyLogcat(`${log}\n${events}`, d.app.appPackage).crash,
            anr: classifyLogcat(`${log}\n${events}`, d.app.appPackage).anr,
            death: classifyDeath(`${log}\n${events}`, d.app.appPackage).lines.slice(0, 3),
          });
          await shell(`am force-stop ${d.app.appPackage}`);
        });
      }
    }
    d.json("intents", results);
    d.save();
  });

  it("records sockets, groups and data at rest through an open, an edit and a close", async () => {
    const d = new D2("h1c");
    await d.probe("boot", async () => d.boot());
    const dump = await shell(`dumpsys package ${d.app.appPackage}`);
    const uid = packageUserId(dump) ?? -1;
    const samples: Record<string, unknown>[] = [];
    const flag = { running: true };
    const sampler = (async () => {
      while (flag.running) {
        const rows = [];
        for (const f of ["tcp", "tcp6", "udp", "udp6"])
          rows.push(...parseProcNet(f, await shell(`cat /proc/net/${f}`)).filter((r) => r.uid === uid));
        samples.push({ t: d.elapsed(), rows });
        await browser.pause(2000);
      }
    })();
    const listing = async (label: string): Promise<void> => {
      const files = await deviceSh(
        `find /data/data/${d.app.appPackage} -type f -exec sh -c 'for f; do echo "$f $(stat -c %s "$f") $(sha256sum "$f" | cut -c1-16)"; done' sh {} + 2>/dev/null; echo`,
      );
      d.json(
        `files-${label}`,
        files
          .trim()
          .split("\n")
          .map((l) => l.replace(`/data/data/${d.app.appPackage}/`, "")),
      );
    };
    await listing("after-boot");
    await d.probe("session", async () => {
      const file = await d.open("data.pdf", buildPdf());
      const pid = (await shell(`pidof ${d.app.appPackage}; echo`)).trim().split(/\s+/)[0] ?? "";
      d.log(`status: ${(await shell(`grep -E "^(Uid|Gid|Groups)" /proc/${pid}/status`)).trim().replace(/\n/g, " | ")}`);
      d.log(`sockets in fd table: ${(await shell(`ls -l /proc/${pid}/fd 2>/dev/null | grep -c socket; echo`)).trim()}`);
      await listing("after-open");
      await d.tap("Edit PDF");
      await browser.pause(2500);
      await d.tap("Add text");
      await browser.pause(1500);
      await d.tapPage();
      await browser.pause(2500);
      await d.typeInFirstField("p3af lane2 data");
      await d.tap("Done");
      await browser.pause(3500);
      await listing("after-edit-done");
      await browser.back();
      await browser.pause(3000);
      await d.look("h1c-readonly-dialog");
      d.log(`Discard: ${String(await d.tap("Discard"))}`);
      await browser.pause(3500);
      await listing("after-discard");
      await d.resetToHome();
      await listing("after-close-and-home");
      // The Recent entry: look at what a long press offers (names only), then remove it if an entry says so.
      const title = file.name.replace(/\.[^.]+$/, "");
      const entries = await browser.$$(`android=new UiSelector().text("${title}")`);
      d.log(`Recent entries for the file on home: ${String(entries.length)}`);
      if (entries[0] !== undefined) {
        await browser.execute("mobile: longClickGesture", { elementId: entries[0].elementId });
        await browser.pause(2500);
        const menu = await d.look("h1c-recent-long-press");
        const remove = (menu["names"] as string[]).find((n) => /remove|delete|forget|clear/i.test(n));
        d.log(
          `long-press menu: ${(menu["names"] as string[]).slice(0, 14).join(" | ")}; remove-like entry ${remove ?? "none"}`,
        );
        if (remove !== undefined) {
          await d.tap(remove);
          await browser.pause(3000);
          await d.look("h1c-after-remove");
          await listing("after-remove-from-recent");
        }
      }
      await removeFromDownloads(file.name).catch(() => undefined);
    });
    flag.running = false;
    await sampler;
    d.json("sockets", { uid, samples });
    d.save();
  });
});
