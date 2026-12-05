import { strict as assert } from "node:assert";
import { browser } from "@wdio/globals";
import { buildValid, hostileVariant, MIME, type Format } from "../../../src/fixtures/artefact-hostile.js";
import { DOWNLOAD_DIR, deviceSha256, freeBytes, placeBytes } from "../../../src/mobile/artefact/files.js";
import { queryRows } from "../../../src/mobile/artefact/mediastore.js";
import { visibleNames } from "../../../src/mobile/artefact/nodes.js";
import { waitForeground } from "../../../src/mobile/artefact/open.js";
import { sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { CaseRun } from "./support.js";

/**
 * P3-AF-FILE-001, the intent half (D4): a VIEW intent for the valid file first (the refusal of this route is recorded: it is
 * a different path from the picker, and a refusal there says nothing about parsing), then for the truncated file, by an
 * explicit Quick Preview component with a `content://` URI, an implicit `content://` VIEW, and an explicit `file://` VIEW.
 * Run 47577404859 refused every one of them, valid or hostile, on the screen "This one won't open", with "Artefact can't open
 * this file any more" for content and `open failed: EACCES` for file://. The oracle here is the plan's for this route: no
 * crash or ANR, the process alive, the source file's hash unchanged. The refusal text is logged, not asserted: it is not an
 * "error shown" for the file (the picker route carries that).
 *
 * Wait limits per case (seconds): placing 10, app in the foreground 15, refusal or viewer 10 = 35. Per suite: the boot hook
 * 150 plus twelve cases at 35 = 570, at or below 720. Measured in run 47577404859: about 10 s per route.
 */
const REFUSAL = "This one won't open";

export function registerRoutesSuite(formats: readonly Format[]): void {
  const caseId = "P3-AF-FILE-001";
  describe(`${caseId} ${formats.join("+")}: intent routes (content:// and file://)`, () => {
    const c = new CaseRun();
    let free: number | undefined;

    before(async () => {
      await c.boot();
      free = await freeBytes();
    });

    after(async () => {
      await c.leakCheck();
    });

    for (const format of formats) {
      for (const label of ["valid", "truncated"] as const) {
        for (const route of ["quick-preview-content", "implicit-content", "quick-preview-file"] as const) {
          it(`${caseId} ${format} ${label} by ${route}: no crash, no ANR, source unchanged`, async () => {
            const prefix = sentinelPrefix(c.runId, caseId);
            const bytes =
              label === "valid" ? buildValid(format) : hostileVariant(format, "truncated", free ?? 0)?.bytes;
            assert.notEqual(bytes, undefined, "no truncated variant could be built");
            const name = sentinelName(prefix, `${label}-${route}.${format}`);
            const path = `${DOWNLOAD_DIR}/${name}`;
            try {
              await adb(["logcat", "-c"]);
              const placed = await placeBytes(name, bytes ?? Buffer.alloc(0), deviceSh, 10_000);
              assert.equal(placed.listed, true, `${name} was not listed by MediaStore`);
              const id = (await queryRows(deviceSh, `_display_name='${name}'`))[0]?.id;
              assert.notEqual(id, undefined, "no MediaStore id for the file");
              const before = await deviceSha256(path);
              const base = `am start -W -a android.intent.action.VIEW -t ${MIME[format]}`;
              const component = `-n ${c.app.appPackage}/.preview.QuickPreviewActivity`;
              const command =
                route === "quick-preview-content"
                  ? `${base} -d content://media/external/file/${id ?? ""} --grant-read-uri-permission ${component}`
                  : route === "implicit-content"
                    ? `${base} -d content://media/external/file/${id ?? ""} --grant-read-uri-permission`
                    : `${base} -d file://${path} ${component}`;
              c.log(`${route}: ${(await shell(command)).trim().replace(/\s+/g, " ").slice(0, 160)}`);
              await waitForeground(browser, c.app.appPackage, "app in the foreground", 15_000);
              const refused = await waitReady(
                browser,
                async () => visibleNames(await browser.getPageSource()).some((n) => n.includes(REFUSAL)) || undefined,
                { what: "refusal screen", timeoutMs: 10_000 },
              ).catch(() => false);
              c.log(`${caseId} ${format} ${label} ${route}: refusal screen ${refused ? "shown" : "not shown"}`);
              assert.equal(await deviceSha256(path), before, "the source file changed");
              await c.assertHealthy(`${format}-${label}-${route}`);
            } catch (error) {
              await c.evidence(`${format}-${label}-${route}`).catch(() => undefined);
              throw error;
            } finally {
              await shell(`am force-stop ${c.app.appPackage}`);
              await c.cleanup(caseId, prefix);
            }
          });
        }
      }
    }
  });
}
