// TEMPORARY discovery spec (CLAUDE.md, artefact exception; D12 removes it). Nothing here asserts: every question is a row
// in artifacts/artefact/discovery/results.json. It is NOT a smoke attempt. Questions: first-run overlays, how a file
// reaches the app, the viewer marker, render statistics, whether an editor is reachable, whether thread stacks work.
//
// Budget (seconds) per question, so the whole suite stays under the 840 s command cap with session start:
// env 45 + overlays 90 + home 120 + picker 75 + content 45 + quick-preview 45 + file 45 + editor 45 + stacks 45 + table 5 = 560.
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
let pickerUp = false;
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
  if (!refused && (await foreground()) === app.appPackage) {
    viewerRoute ??= async () => {
      await shell(command);
      await new Promise((resolve) => setTimeout(resolve, 6000));
    };
  }
  return `am said: ${said.slice(0, 160)}; refusal text on screen: ${String(refused)}; names: ${names.slice(0, 12).join(" | ")}`;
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

    await disc.question("home", 120_000, async () => {
      const xml = await source();
      const nodes = parseNodes(xml);
      disc.save(
        "home-nodes.json",
        JSON.stringify(
          nodes.filter((n) => nodeName(n) !== "" || n.clickable),
          null,
          2,
        ),
      );
      const wanted =
        /open|file|browse|pick|import|add|new|recent|document|pdf|folder|\+|plus|create|scan|storage|device/i;
      const named = nodes.filter((n) => nodeName(n) !== "" && selectorFor(n) !== undefined);
      const seen = new Set<string>();
      const candidates = [
        ...named.filter((n) => wanted.test(nodeName(n))),
        ...named.filter((n) => !wanted.test(nodeName(n))),
      ].filter((n) => {
        const name = nodeName(n);
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
      });
      const tried: string[] = [];
      for (const node of candidates.slice(0, 6)) {
        const name = nodeName(node);
        try {
          await browser.$(selectorFor(node) ?? "").click();
        } catch {
          tried.push(`${name}: click failed`);
          continue;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const pkg = await foreground();
        const after = await grab(`home-tap-${String(tried.length + 1)}`);
        tried.push(`${name} -> ${pkg}: ${after.slice(0, 8).join(" | ")}`);
        if (pkg !== app.appPackage) {
          pickerUp = true;
          break;
        }
        await browser.back();
        if ((await foreground()) !== app.appPackage) await restart();
      }
      return `home names: ${visibleNames(xml).join(" | ")}; tried: ${tried.join(" ;; ")}; picker up: ${String(pickerUp)}`;
    });

    await disc.question("route-picker", 75_000, async () => {
      if (!pickerUp) return "the system picker was not reached from the home screen";
      const steps: string[] = [];
      for (let i = 1; i <= 4; i += 1) {
        const names = await grab(`picker-${String(i)}`);
        const fixture = browser.$(`android=new UiSelector().textContains("${FIXTURE_NAME.slice(0, 14)}")`);
        if (await fixture.isExisting()) {
          await fixture.click();
          steps.push("clicked the fixture");
          break;
        }
        if (names.includes("Downloads") && (await browser.$(byText("Downloads")).isExisting())) {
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
      await new Promise((resolve) => setTimeout(resolve, 5000));
      const names = await grab("route-picker-result");
      const refused = names.some((n) => /won't open/i.test(n));
      if (!refused && (await foreground()) === app.appPackage) {
        viewerRoute ??= async () => {
          await restart();
        };
      }
      return `${steps.join(", ")}; package ${await foreground()}; refusal text: ${String(refused)}`;
    });

    const uri = (): string => {
      const id = /_id=(\d+)/.exec(disc.facts["mediaStore"] ?? "")?.[1];
      return id === undefined ? "" : `content://media/external/file/${id}`;
    };

    await disc.question("route-content-intent", 45_000, async () => {
      const u = uri();
      if (u === "") return "no MediaStore row for the fixture, so no content:// URI";
      return route(
        "route-content",
        `am start -W --grant-read-uri-permission -a android.intent.action.VIEW -d ${u} -t application/pdf -p ${app.appPackage}`,
      );
    });

    await disc.question("route-quick-preview", 45_000, async () => {
      const u = uri();
      const component = /([\w.]+\/[\w.$]+)/.exec(disc.facts["resolvePdf"] ?? "")?.[1];
      if (u === "" || component === undefined)
        return `no URI or no component from resolve-activity: ${disc.facts["resolvePdf"] ?? ""}`;
      return route(
        "route-quick-preview",
        `am start -W --grant-read-uri-permission -n ${component} -a android.intent.action.VIEW -d ${u} -t application/pdf`,
      );
    });

    await disc.question("route-file-scheme", 45_000, async () =>
      route(
        "route-file",
        `am start -W -a android.intent.action.VIEW -d file://${FIXTURE_PATH} -t application/pdf -p ${app.appPackage}`,
      ),
    );

    await disc.question("editor", 45_000, async () => {
      if (viewerRoute === undefined)
        return "no route reached a screen that is not the refusal, so no viewer to explore";
      await viewerRoute();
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
