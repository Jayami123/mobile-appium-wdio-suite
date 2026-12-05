import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { buildValid, FORMATS, hostileVariant, MIME } from "../../../src/fixtures/artefact-hostile.js";
import {
  deviceSha256,
  freeBytes,
  placeBytes,
  removeFromDownloads,
  DOWNLOAD_DIR,
} from "../../../src/mobile/artefact/files.js";
import { queryRows } from "../../../src/mobile/artefact/mediastore.js";
import { byDescription, byText } from "../../../src/mobile/artefact/nodes.js";
import { currentRunId, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { AF, DOCUMENTS_UI } from "../../../src/mobile/artefact/screens.js";
import { waitForeground } from "../../../src/mobile/artefact/open.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { Discovery } from "./common.js";

/**
 * Discovery D5 (temporary): the two intent routes of D4 (an explicit Quick Preview VIEW and an implicit VIEW, plus
 * file://) for a valid and a truncated file of each format; the picker's Downloads navigation by names (D12, with a
 * zero-byte file); device facts (df, density, trim-memory level names, rotation settings, adb root).
 */
describe("P3-AF discovery d5 (intent routes, picker navigation, device facts)", () => {
  it("records the device facts", async () => {
    const d = new Discovery("d5facts");
    const facts: Record<string, string> = {};
    for (const [key, command] of Object.entries({
      id: "id",
      sdk: "getprop ro.build.version.sdk",
      df: "df -k /sdcard",
      size: "wm size",
      density: "wm density",
      fontScale: "settings get system font_scale",
      rotation: "settings get system accelerometer_rotation; settings get system user_rotation",
      trimHelp: "am help | grep -i -B1 -A3 trim",
      pm: `dumpsys package ${d.app.appPackage} | grep -E "allowBackup|flags=|versionName|userId|dataDir"`,
      gid: `cat /proc/$(pidof ${d.app.appPackage} || echo 1)/status | grep -E "^(Uid|Gid|Groups)"`,
      dataDir: `ls -laR /data/data/${d.app.appPackage}/files 2>&1 | head -40`,
    })) {
      facts[key] = (await d.probe(`fact ${key}`, async () => shell(command))) ?? "unavailable";
    }
    d.json("facts", facts);
    await d.probe("dumpsys package (full)", async () => {
      writeFileSync(join(d.dir, "d5-dumpsys-package.txt"), await shell(`dumpsys package ${d.app.appPackage}`), "utf8");
    });
  });

  it("records the intent routes", async () => {
    const d = new Discovery("d5routes", 620);
    const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
    const free = await freeBytes();
    await d.probe("boot", async () => d.boot());
    const out: Record<string, unknown>[] = [];
    for (const format of FORMATS) {
      for (const label of ["valid", "truncated"] as const) {
        const bytes =
          label === "valid"
            ? buildValid(format)
            : (hostileVariant(format, "truncated", free ?? 0)?.bytes ?? Buffer.alloc(0));
        const name = sentinelName(prefix, `${label}.${format}`);
        const path = `${DOWNLOAD_DIR}/${name}`;
        const mime = MIME[format];
        await d.probe(`place ${name}`, async () => placeBytes(name, bytes));
        const rows = await queryRows(deviceSh, `_display_name='${name}'`);
        const id = rows[0]?.id;
        const routes: Record<string, string> = {};
        if (id !== undefined) {
          routes["quick-preview-content"] =
            `am start -W -a android.intent.action.VIEW -d content://media/external/file/${id} -t ${mime} --grant-read-uri-permission -n ${d.app.appPackage}/.preview.QuickPreviewActivity`;
          routes["implicit-content"] =
            `am start -W -a android.intent.action.VIEW -d content://media/external/file/${id} -t ${mime} --grant-read-uri-permission`;
        }
        routes["quick-preview-file"] =
          `am start -W -a android.intent.action.VIEW -d file://${path} -t ${mime} -n ${d.app.appPackage}/.preview.QuickPreviewActivity`;
        for (const [route, command] of Object.entries(routes)) {
          if (!d.hasBudget(`${format} ${label} ${route}`)) break;
          const record: Record<string, unknown> = { format, label, route };
          await d.probe(`${format} ${label} ${route}`, async () => {
            await adb(["logcat", "-c"]);
            const before = await deviceSha256(path);
            record["am"] = (await shell(command)).trim().replace(/\s+/g, " ").slice(0, 300);
            await browser.pause(4000);
            record["screen"] = await d.names();
            await d.snap(`${format}-${label}-${route}`);
            record["process"] = await d.processState();
            record["sourceHashUnchanged"] = before === (await deviceSha256(path));
          });
          out.push(record);
          await shell(`am force-stop ${d.app.appPackage}`);
        }
        await d.probe(`cleanup ${name}`, async () => removeFromDownloads(name));
      }
    }
    d.json("routes", out);
  });

  it("records the picker's Downloads navigation", async () => {
    const d = new Discovery("d5picker", 400);
    const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
    const zero = sentinelName(prefix, "zero.pdf");
    const tiny = sentinelName(prefix, "tiny.pdf");
    await d.probe("boot", async () => d.boot());
    await d.probe("place", async () => {
      const a = await placeBytes(zero, Buffer.alloc(0));
      const b = await placeBytes(tiny, buildValid("pdf"));
      d.json("placed", { zero: a, tiny: b });
    });
    await d.probe("picker", async () => {
      await tapOn(browser, AF.create, { ...d.common, name: "create" });
      await tapOn(browser, AF.openFile, { ...d.common, name: "open file" });
      await waitForeground(browser, DOCUMENTS_UI, "DocumentsUI", 30_000);
      await browser.pause(2000);
      const first = await d.names();
      d.json("picker-first", first);
      await d.snap("picker-first");
      for (const candidate of ["Show roots", "Navigate up", "Open drawer", "Menu", "Downloads"]) {
        for (const s of [byText(candidate), byDescription(candidate)]) {
          if (await browser.$(s).isExisting()) {
            d.log(`picker: tapping ${candidate}`);
            await browser.$(s).click();
            await browser.pause(2000);
            d.json(`picker-after-${candidate.replace(/\s+/g, "-")}`, await d.names());
            await d.snap(`picker-after-${candidate.replace(/\s+/g, "-")}`);
            break;
          }
        }
      }
    });
    await d.probe("cleanup", async () => {
      await removeFromDownloads(zero);
      await removeFromDownloads(tiny);
    });
  });
});
