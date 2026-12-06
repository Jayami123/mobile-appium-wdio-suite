import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { aapt2, exportedSet, parseManifestComponents } from "../../../src/mobile/artefact/aapt.js";
import { classifyDeath, diedFromLog } from "../../../src/mobile/artefact/death.js";
import {
  mistypedStarts,
  oversizedFromFile,
  plainStart,
  startOutcome,
  type HostileIntent,
} from "../../../src/mobile/artefact/exported.js";
import { classifyLogcat } from "../../../src/mobile/artefact/logcat.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { adb, shell } from "../../../src/oracles/adb.js";
import { CaseRun } from "../lane1/support.js";
import { APK_PATH } from "./apk.js";

/**
 * P3-AF-MASVS-001: drive each exported entry with null, oversized and mistyped extras. Plan oracle: the allowlist unchanged, no crash, no document shown while locked.
 *
 * The allowlist is what the pinned APK actually exports, read from its merged manifest (`aapt2 dump xmltree --file AndroidManifest.xml`, lane 2 discovery run 47637318033,
 * `discovery/h1a-xmltree.txt`): FOUR components, the three the app declares (`MainActivity`, `QuickPreviewActivity`, `WidgetPickActivity`) and one that a library adds,
 * `androidx.profileinstaller.ProfileInstallReceiver` (exported, guarded by `android.permission.DUMP`). The plan says five and the owner's ruling says three; the merged
 * manifest says four, and the first test pins that. The lock clause is "not checked": there is no app lock at the pinned tag (docs/plans/2026-12-06-p3-af-lane2.md).
 *
 * Extras: no extras, a 100,000-byte string (from a device file: 64 KiB through `adb shell` and 400 KiB on the host failed on the sender's side in discovery, so the
 * sender's limit is recorded, not treated as an app failure), and wrong-typed extras (int, string, boolean and string array for the key the component may read as a Uri).
 * The receiver is not driven: a shell broadcast would hold DUMP and act on the app's profile; `am start` for a receiver is refused by the system (discovery h1b).
 *
 * Wait limits per test (seconds): the allowlist test 0; per component 7 intents x 8 (foreground stable) = 56, plus the `afterEach` force-stop 0 = 56. Per suite: boot 150 + 3 x 56 = 318.
 */
export const ALLOWLIST: readonly string[] = [
  "activity com.chethan616.clearpdf.MainActivity",
  "activity com.chethan616.clearpdf.preview.QuickPreviewActivity",
  "activity com.chethan616.clearpdf.widget.WidgetPickActivity",
  "receiver androidx.profileinstaller.ProfileInstallReceiver",
];
const caseId = "P3-AF-MASVS-001";
const BIG = "/data/local/tmp/p3af-lane2-big.txt";

describe(`${caseId} exported entries and hostile extras`, () => {
  const c = new CaseRun();
  const xmltree = (): string => aapt2(["dump", "xmltree", "--file", "AndroidManifest.xml", APK_PATH()]);
  const components = (): ReturnType<typeof parseManifestComponents> =>
    parseManifestComponents(xmltree(), c.app.appPackage);
  let local = "";

  before(async () => {
    await c.boot();
    local = mkdtempSync(join(tmpdir(), "p3af-big-"));
    writeFileSync(join(local, "p3af-lane2-big.txt"), "a".repeat(100_000));
    await adb(["push", join(local, "p3af-lane2-big.txt"), BIG]);
  });

  afterEach(async () => {
    await shell(`am force-stop ${c.app.appPackage}`);
  });

  after(async () => {
    rmSync(local, { recursive: true, force: true });
    await shell(`rm -f ${BIG}`);
    await c.leakCheck();
  });

  it(`${caseId} the exported set of the merged manifest equals the allowlist`, () => {
    const actual = exportedSet(components());
    c.log(`${caseId}: exported by the merged manifest: ${actual.join(" | ")}`);
    c.log(`${caseId}: lock clause not checked, no app lock at the pinned tag (no document is ever behind a lock here)`);
    assert.deepEqual(actual, [...ALLOWLIST].sort());
    return Promise.resolve();
  });

  for (const target of ALLOWLIST.filter((a) => a.startsWith("activity "))) {
    const cls = target.slice("activity ".length);
    it(`${caseId} ${cls.split(".").at(-1) ?? cls}: no extras, an oversized extra and mistyped extras do not crash it`, async () => {
      const component = components().find((x) => x.name === cls);
      assert.ok(component, `${cls} is not in the manifest`);
      const action = component.actions.find((a) => /SEND$|VIEW$|CONFIGURE$/.test(a));
      const intents: HostileIntent[] = [
        plainStart(c.app.appPackage, cls, action),
        oversizedFromFile(c.app.appPackage, cls, "android.intent.extra.TEXT", BIG, 100_000, action),
        ...mistypedStarts(c.app.appPackage, cls, "android.intent.extra.STREAM", action),
        ...mistypedStarts(c.app.appPackage, cls, "appWidgetId", action).slice(1, 2),
      ];
      for (const intent of intents) {
        await c.clearLogs();
        const output = await shell(intent.command).catch(
          (error: unknown) => `sender failure: ${error instanceof Error ? error.message : "error"}`,
        );
        const outcome = startOutcome(output);
        // The foreground is stable once two reads a second apart agree: the activity may finish at once (the picker-style ones do).
        let last = "";
        const foreground = await waitReady(
          browser,
          async () => {
            const now = await browser.getCurrentPackage();
            const stable = now === last;
            last = now;
            return stable ? now : false;
          },
          { what: `a stable foreground after ${intent.label}`, timeoutMs: 8_000 },
        ).catch(() => "unsettled");
        const log = await c.saveLogcat(`masvs-001-${cls.split(".").at(-1) ?? "c"}`);
        const crash = classifyLogcat(log, c.app.appPackage);
        const death = classifyDeath(log, c.app.appPackage);
        c.log(
          `${caseId} ${cls.split(".").at(-1) ?? cls} ${intent.label}: am ${outcome}, foreground ${foreground}, crash ${String(crash.crash)}, anr ${String(crash.anr)}, process death in the log ${String(diedFromLog(death))}`,
        );
        assert.equal(crash.crash, false, `crash after ${intent.label}: ${crash.lines.join(" | ")}`);
        assert.equal(crash.anr, false, `ANR after ${intent.label}: ${crash.lines.join(" | ")}`);
        assert.equal(
          diedFromLog(death),
          false,
          `the app process died after ${intent.label}: ${death.lines.join(" | ")}`,
        );
        await shell(`am force-stop ${c.app.appPackage}`);
      }
    });
  }
});
