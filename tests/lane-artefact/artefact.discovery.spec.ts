// TEMPORARY discovery spec (CLAUDE.md, artefact exception; D12 removes it). Nothing here asserts: every question is a row
// in artifacts/artefact/discovery/results.json. It is NOT a smoke attempt. Questions: first-run overlays, how a file
// reaches the app, the viewer marker, render statistics, whether an editor is reachable, whether thread stacks work.
//
// Budget (seconds) per question, so the whole suite stays under the 840 s command cap with session start:
// env 45 + overlays 90 + home 20 + picker 150 + quick-preview 60 + editor 60 + stacks 45 + cleanup 15 = 485.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { browser } from "@wdio/globals";
import {
  buildPdf,
  FIXTURE_NAME,
  FIXTURE_PATH,
  fixtureExists,
  placeFixture,
  removeFixture,
} from "../../src/fixtures/artefact-pdf.js";
import { Discovery, screenStats, type ScreenStats } from "../../src/mobile/artefact/discovery.js";
import { classifyLogcat } from "../../src/mobile/artefact/logcat.js";
import {
  byDescription,
  byText,
  parseNodes,
  nodeName,
  selectorFor,
  visibleNames,
} from "../../src/mobile/artefact/nodes.js";
import { launchFresh } from "../../src/mobile/device.js";
import { readAppIdentity } from "../../src/mobile/pins.js";
import { waitReady } from "../../src/mobile/ready.js";
import { permissionDialog, settle, type InterruptHandler } from "../../src/mobile/settle.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";
import { captureThreadStacks } from "../../src/mobile/threads.js";
import { adb, dumpLogcat, screenshot, shell } from "../../src/oracles/adb.js";

const app = readAppIdentity(process.cwd(), "artefact");
const run = new SmokeRun("artefact");
const disc = new Discovery(join(process.cwd(), "artifacts", "artefact", "discovery"), run.log);

/**
 * First-run handlers. "Skip" and "Continue" are TextViews on the Welcome screen of this pinned build: spike dump
 * 009-sp7-p1-home.xml (run 47050922498). The clickable View around each has no name, so the TextView is tapped.
 */
const welcomeSkip: InterruptHandler = {
  id: "af-welcome-skip",
  present: async (b) => b.$(byText("Skip")).isExisting(),
  handle: async (b) => {
    await b.$(byText("Skip")).click();
  },
};
const handlers = run.watch([permissionDialog, welcomeSkip]);

/** Screens seen so far, with render statistics, for the comparison table. */
const stats = new Map<string, ScreenStats>();
const screens = new Map<string, string[]>();
let viewerRoute: (() => Promise<void>) | undefined;

const source = async (): Promise<string> =>
  waitReady(browser, async () => browser.getPageSource(), { what: "page source", timeoutMs: 20_000 });
const foreground = async (): Promise<string> => browser.getCurrentPackage();

/** Page source, screenshot, names, render statistics and logcat verdict for the screen as it is now. */
async function grab(label: string): Promise<string[]> {
  await run.snapshot(browser, label);
  const names = visibleNames(await source());
  screens.set(label, names);
  try {
    stats.set(label, screenStats(await screenshot()));
  } catch (error) {
    run.log(`${label}: render stats failed: ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : ""}`);
  }
  const log = (await dumpLogcat()).toString("utf8");
  disc.save(`logcat-${label}.txt`, log.split("\n").slice(-250).join("\n"));
  const verdict = classifyLogcat(log, app.appPackage);
  run.log(
    `${label}: package ${await foreground()}, crash=${String(verdict.crash)} anr=${String(verdict.anr)}, names: ${names.slice(0, 20).join(" | ")}`,
  );
  return names;
}

async function restart(): Promise<void> {
  await shell(`am force-stop ${app.appPackage}`);
  await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
  await waitReady(browser, async () => (await foreground()) === app.appPackage, {
    what: "app in the foreground",
    timeoutMs: 30_000,
  });
}

/** Any route: stop the app, start it by the given command, wait for the screen, grab it. */
async function route(label: string, command: string): Promise<string> {
  await shell(`am force-stop ${app.appPackage}`);
  await adb(["logcat", "-c"]);
  const said = (await shell(command)).trim().replace(/\s+/g, " ");
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const names = await grab(label);
  const refused = names.some((n) => /won't open/i.test(n));
  return `am said: ${said.slice(0, 160)}; refusal text on screen: ${String(refused)}; names: ${names.slice(0, 12).join(" | ")}`;
}

/** Names on the refusal screen of run 47558585880 (dump run/010-route-content.xml). A marker must not be one of them. */
const REFUSAL_NAMES = [
  "Artefact mascot, hit a problem",
  "This one won't open",
  "Artefact can't open this file any more. Open it again from the app it's in, or with Open file.",
  "Close",
  "Quick Preview",
];

async function clickWhenShown(selector: string, what: string): Promise<void> {
  await waitReady(browser, async () => browser.$(selector).isExisting(), { what: `${what} shown`, timeoutMs: 20_000 });
  await browser.$(selector).click();
}

/**
 * Home, Create, Open file, the system picker, the fixture by name. Dumps at every picker screen. Ends by grabbing the
 * app screen twice (6 s and 12 s after the pick) so a slow render shows in the statistics.
 */
async function pickerFlow(): Promise<{ reached: boolean; note: string }> {
  const steps: string[] = [];
  await clickWhenShown(byDescription("Create"), "Create");
  await clickWhenShown(byText("Open file"), "Open file");
  await waitReady(browser, async () => (await foreground()) !== app.appPackage, {
    what: "system picker in the foreground",
    timeoutMs: 30_000,
  });
  steps.push(`picker package ${await foreground()}`);
  let picked = false;
  for (let i = 1; i <= 6 && !picked; i += 1) {
    const names = await grab(`picker-${String(i)}`);
    const fixture = browser.$(`android=new UiSelector().textContains("${FIXTURE_NAME.slice(0, 14)}")`);
    if (await fixture.isExisting()) {
      await fixture.click();
      steps.push(`clicked the fixture on picker screen ${String(i)}`);
      picked = true;
    } else if (await browser.$(byText("Downloads")).isExisting()) {
      await browser.$(byText("Downloads")).click();
      steps.push("opened Downloads");
    } else if (await browser.$(byDescription("Show roots")).isExisting()) {
      await browser.$(byDescription("Show roots")).click();
      steps.push("opened the roots drawer");
    } else {
      steps.push(`no way on; names: ${names.slice(0, 15).join(" | ")}`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (!picked) return { reached: false, note: steps.join(", ") };
  await waitReady(browser, async () => (await foreground()) === app.appPackage, {
    what: "app back in the foreground",
    timeoutMs: 30_000,
  });
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const at6 = await grab("viewer-6s");
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const at12 = await grab("viewer-12s");
  const refused = at12.some((n) => /won't open/i.test(n));
  const reached = !refused && (await foreground()) === app.appPackage && !at12.includes("Your Artefacts");
  disc.facts["viewerOnlyNames"] = JSON.stringify(at12.filter((n) => !REFUSAL_NAMES.includes(n)));
  return {
    reached,
    note: `${steps.join(", ")}; refusal text: ${String(refused)}; viewer reached: ${String(reached)}; names at 6 s: ${at6.slice(0, 20).join(" | ")}; names at 12 s: ${at12.slice(0, 20).join(" | ")}`,
  };
}

describe("P3-AF discovery (temporary, uncounted, asserts nothing)", () => {
  it("runs every question and writes the table", async () => {
    await disc.question("env", 45_000, async () => {
      writeFileSync(join(tmpdir(), FIXTURE_NAME), buildPdf());
      await placeFixture(join(tmpdir(), FIXTURE_NAME));
      await new Promise((resolve) => setTimeout(resolve, 4000));
      const facts: Record<string, string> = {
        sdk: (await shell("getprop ro.build.version.sdk")).trim(),
        id: (await shell("id")).trim(),
        fixtureListing: (await shell(`ls -l ${FIXTURE_PATH}`)).trim(),
        mediaStore: (
          await shell(
            `content query --uri content://media/external/file --projection _id:_display_name:owner_package_name --where "_display_name='${FIXTURE_NAME}'"`,
          )
        ).trim(),
        documentsUi: (await shell("pm list packages | grep -i documentsui; echo end")).trim().replace(/\s+/g, " "),
        resolvePdf: (
          await shell(
            `cmd package resolve-activity --brief -a android.intent.action.VIEW -t application/pdf ${app.appPackage}`,
          )
        ).trim(),
      };
      Object.assign(disc.facts, facts);
      disc.save("dumpsys-package.txt", await shell(`dumpsys package ${app.appPackage}`));
      return `fixture present: ${String(await fixtureExists())}; ${JSON.stringify(facts)}`;
    });

    await disc.question("overlays", 90_000, async () => {
      await launchFresh(browser, app, run.log);
      const first = await grab("first-launch");
      const fired = await settle(browser, {
        what: "first-run overlays",
        handlers,
        quietMs: 4000,
        timeoutMs: 80_000,
        log: run.log,
      });
      const last = await grab("after-overlays");
      return `first screen: ${first.slice(0, 10).join(" | ")}; fired in order: ${fired.join(", ") || "none"}; settled on: ${last.slice(0, 10).join(" | ")}`;
    });

    await disc.question("home", 20_000, async () => {
      const xml = await source();
      disc.save(
        "home-nodes.json",
        JSON.stringify(
          parseNodes(xml).filter((n) => nodeName(n) !== "" || n.clickable),
          null,
          2,
        ),
      );
      return `home names: ${visibleNames(xml).join(" | ")}`;
    });

    await disc.question("route-picker", 150_000, async () => {
      const result = await pickerFlow();
      if (result.reached) viewerRoute ??= async () => restart().then(async () => pickerFlow().then(() => undefined));
      return result.note;
    });

    const uri = (): string => {
      const id = /_id=(\d+)/.exec(disc.facts["mediaStore"] ?? "")?.[1];
      return id === undefined ? "" : `content://media/external/file/${id}`;
    };

    await disc.question("route-quick-preview", 60_000, async () => {
      const u = uri();
      if (u === "") return "no MediaStore row for the fixture, so no content:// URI";
      const resolved = (
        await shell(
          `cmd package resolve-activity --brief -a android.intent.action.VIEW -d ${u} -t application/pdf ${app.appPackage}`,
        )
      ).trim();
      disc.facts["resolveWithUri"] = resolved;
      const component = /([\w.]+\/[\w.$]+)\s*$/m.exec(resolved)?.[1];
      if (component === undefined) return `no component from resolve-activity: ${resolved.replace(/\s+/g, " ")}`;
      const command = `am start -W --grant-read-uri-permission -n ${component} -a android.intent.action.VIEW -d ${u} -t application/pdf`;
      const note = await route("route-quick-preview", command);
      const names = screens.get("route-quick-preview") ?? [];
      const reached =
        (await foreground()) === app.appPackage &&
        !names.some((n) => /won't open/i.test(n)) &&
        !names.includes("Your Artefacts");
      if (reached)
        viewerRoute ??= async () => {
          await shell(command);
        };
      return `resolved: ${resolved.replace(/\s+/g, " ")}; ${note}`;
    });

    await disc.question("editor", 60_000, async () => {
      if (viewerRoute === undefined) return "no route reached the viewer, so there is none to explore";
      await viewerRoute();
      await new Promise((resolve) => setTimeout(resolve, 6000));
      const names = await grab("viewer-again");
      const wanted = /edit|annot|pen|draw|text|tools|more|menu/i;
      const node = parseNodes(await source()).find((n) => wanted.test(nodeName(n)) && selectorFor(n) !== undefined);
      if (node === undefined) return `viewer names: ${names.join(" | ")}; no edit-like control`;
      await browser.$(selectorFor(node) ?? "").click();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const after = await grab("editor-try");
      return `tapped ${nodeName(node)}; names after: ${after.slice(0, 15).join(" | ")}`;
    });

    await disc.question("thread-stacks-self-test", 45_000, async () => {
      await restart();
      const lines: string[] = [];
      const saved = await captureThreadStacks(join(disc.dir, "stack-test"), app.appPackage, (l) => {
        lines.push(l);
        run.log(l);
      });
      return `file: ${saved ?? "none"}; ${lines.join("; ")}`;
    });

    await disc.question("cleanup", 15_000, async () => {
      await removeFixture();
      return `fixture present after removal: ${String(await fixtureExists())}`;
    });

    const table = [...stats.entries()]
      .map(
        ([label, s]) =>
          `${label.padEnd(22)} full ${s.full.nonBackground.toFixed(4)} page ${s.page.nonBackground.toFixed(4)} bg ${s.page.background}`,
      )
      .join("\n");
    disc.save("render-stats.txt", `${table}\n`);
    disc.save("screens.json", JSON.stringify(Object.fromEntries(screens), null, 2));
    run.log(`render stats (non-background fraction):\n${table}`);
    run.log(`discovery table:\n${disc.table()}`);
    disc.write();
  });
});
