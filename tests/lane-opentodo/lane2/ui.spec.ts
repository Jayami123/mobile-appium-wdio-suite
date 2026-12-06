import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { screenshot, shell } from "../../../src/oracles/adb.js";
import {
  displaySize,
  interactive,
  nameOf,
  outsideDisplay,
  parseNodes,
  smallTargets,
  spacingExceptionApplies,
  unnamed,
  type A11yNode,
} from "../../../src/mobile/opentodo/a11y-audit.js";
import { boxContrast, diffFraction, type Box } from "../../../src/mobile/opentodo/contrast.js";
import { expectDefect } from "../../../src/mobile/opentodo/expected-defect.js";
import { density, getSystem, restoreSystem, setFontScale } from "../../../src/mobile/opentodo/display.js";
import { closeKit, openApp, openKit, sleep, withCase, type Kit } from "../../../src/mobile/opentodo/kit.js";
import { OTX } from "../../../src/mobile/opentodo/lane1-screens.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { tapOn } from "../../../src/mobile/typing.js";
import { PKG } from "./helpers.js";

/**
 * OpenTodo lane 2, group ot-l2-ui: P3-OT-A11Y-001/002/003 and P3-OT-VIS-001/002. The owner is on the device with an empty account
 * (fresh harness), so the screens hold no task rows. Evidence: discovery run 47615556303 (density 160, display 320x640, so one
 * pixel is one dp; full-screen clickable View containers carry no name; "Open menu" is 40x41 dp).
 * D16: nothing is allowlisted here. A gate that fails on a product control is a finding (stop S1), never a silent exception.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

type Screen = "Inbox" | "Today" | "Upcoming";
const goTo = async (screen: Screen): Promise<void> => {
  await tapOn(browser, OTX.destination(screen), { ...kit.common, name: screen });
  await sleep(2500);
};

/**
 * A container is not a control: a node that spans 80% of the display or more, or that encloses another interactive node
 * (counted run 47616476964: the add dialog's two clickable Views, [0,24][320,394], enclose Close, the field and the chips).
 */
const isContainer = (n: A11yNode, size: { width: number; height: number }, all: readonly A11yNode[]): boolean => {
  const b = n.bounds;
  if (b === undefined) return false;
  const area = (b.right - b.left) * (b.bottom - b.top);
  if (area >= 0.8 * size.width * size.height) return true;
  return all.some(
    (o) =>
      o !== n &&
      o.bounds !== undefined &&
      o.bounds.left >= b.left &&
      o.bounds.top >= b.top &&
      o.bounds.right <= b.right &&
      o.bounds.bottom <= b.bottom,
  );
};

async function controls(label: string): Promise<{ nodes: A11yNode[]; size: { width: number; height: number } }> {
  const source = await browser.getPageSource();
  await kit.run.snapshot(browser, `audit-${label}`);
  const size = displaySize(source);
  assert.ok(size !== undefined && size.width > 0, "the display size was not in the page source");
  const all = interactive(parseNodes(source), PKG);
  const nodes = all.filter((n) => !isContainer(n, size, all));
  kit.run.log(
    `audit ${label}: ${String(nodes.length)} control(s) on a ${String(size.width)}x${String(size.height)} display`,
  );
  assert.ok(nodes.length >= 3, `too few controls found on ${label}: the audit would mean nothing`);
  return { nodes, size };
}

async function openDialog(): Promise<void> {
  await tapOn(browser, OTX.addTaskOpen, { ...kit.common, name: "add task (bottom bar)" });
  await waitReady(browser, async () => (await browser.$(OTX.dialogInput).isDisplayed()) || undefined, {
    what: "the add dialog's input",
    timeoutMs: 30_000,
  });
}

async function closeDialog(): Promise<void> {
  await browser.$(OTX.dialogClose).click();
  await sleep(1500);
}

/** The four screens the audits read: Inbox, Today, Upcoming and the add dialog. */
async function eachScreen(run: (label: string) => Promise<void>): Promise<void> {
  await openApp(browser, kit, "owner");
  for (const screen of ["Inbox", "Today", "Upcoming"] as const) {
    await goTo(screen);
    await run(screen.toLowerCase());
  }
  await goTo("Inbox");
  await openDialog();
  await run("add-dialog");
  await closeDialog();
}

describe("P3-OT-A11Y-001 every interactive node on four screens has a name", () => {
  it("finds no unnamed control on Inbox, Today, Upcoming and the add dialog", async () => {
    await withCase(kit, "P3-OT-A11Y-001", async () => {
      const misses: string[] = [];
      await eachScreen(async (label) => {
        const { nodes } = await controls(label);
        for (const n of unnamed(nodes))
          misses.push(`${label}: ${n.cls.split(".").pop() ?? ""} ${JSON.stringify(n.bounds)}`);
      });
      for (const m of misses) kit.run.log(`unnamed control: ${m}`);
      assert.deepEqual(misses, [], "controls without an accessible name");
    });
  });
});

/** Evidence for P3-OT-BUG-1: discovery run 47615556303 and counted runs 47616476964, 47617296948 and 47618080559. */
const BUG1_EVIDENCE =
  "runs 47615556303, 47616476964, 47617296948, 47618080559; docs/findings/P3-OT-BUG-1-opentodo-touch-targets-under-24-dp.md";

describe("P3-OT-A11Y-002 touch targets and font scale 2.0", () => {
  it("keeps Add task and the bottom bar inside the display at font scale 2.0", async () => {
    await withCase(kit, "P3-OT-A11Y-002", async (c) => {
      const previousScale = await getSystem("font_scale");
      c.cleanup.add("font scale", async () => {
        await restoreSystem("font_scale", previousScale);
      });
      await openApp(browser, kit, "owner");
      await setFontScale("2.0");
      await sleep(5000);
      await goTo("Inbox");
      const { nodes, size } = await controls("inbox-font2");
      const out = outsideDisplay(nodes, size).map((n) => nameOf(n));
      kit.run.log(`font scale 2.0: controls outside the display: [${out.join(", ")}]`);
      for (const name of ["Add task", "Inbox", "Today", "Upcoming", "Search"]) {
        assert.ok(
          nodes.some((n) => nameOf(n) === name),
          `${name} is not among the controls at font scale 2.0`,
        );
      }
      assert.deepEqual(out, [], "primary actions leave the display at font scale 2.0");
    });
  });

  it("measures the touch area of every control: under 24 dp is the expected defect, 24 to 48 dp is an observation", async () => {
    await withCase(kit, "P3-OT-A11Y-002", async () => {
      // The touch area is the element's own box: the app is a web page, so there is no Compose minimum size, no TouchDelegate
      // and no clickable parent (the audit drops enclosing containers). Its stylesheet sets 44 px minimums only under
      // `@media (pointer: coarse)` (web/src/index.css:1846 and :1862). The input devices of this emulator are logged below.
      kit.run.log(
        `input devices: ${(await shell(`dumpsys input | grep -E "^ +[0-9]+: |Sources:|Classes:" | head -12; true`)).trim().replace(/\s+/g, " ").slice(0, 400)}`,
      );
      const dpi = await density();
      const under24: string[] = [];
      const between: string[] = [];
      const spacing: string[] = [];
      await eachScreen(async (label) => {
        const { nodes } = await controls(label);
        const strict = new Set(smallTargets(nodes, dpi, 24).map((t) => `${t.name}|${t.cls}`));
        for (const t of smallTargets(nodes, dpi, 48)) {
          const line = `${label}: "${t.name}" ${t.cls} ${String(t.widthDp)}x${String(t.heightDp)} dp`;
          if (strict.has(`${t.name}|${t.cls}`)) {
            under24.push(line);
            const node = nodes.find((n) => nameOf(n) === t.name && n.cls.endsWith(t.cls));
            if (node !== undefined)
              spacing.push(
                `${line}: WCAG 2.5.8 spacing exception applies ${String(spacingExceptionApplies(node, nodes, dpi))}`,
              );
          } else between.push(line);
        }
      });
      for (const l of between) kit.run.log(`OBSERVATION (24 to 48 dp, Android guideline): ${l}`);
      for (const l of spacing) kit.run.log(`under 24 dp: ${l}`);
      // Guards, outside the wrapper: the audit saw the screens at all.
      assert.ok(between.length + under24.length > 0, "no control was measured");
      // The correct behaviour, inside the wrapper only: no control has a touch area under 24 x 24 dp (WCAG 2.2, 2.5.8).
      await expectDefect(
        "P3-OT-BUG-1",
        BUG1_EVIDENCE,
        () => {
          assert.deepEqual(under24, [], "controls with a touch area under 24 dp");
        },
        kit.run.log,
      );
    });
  });
});

const NIGHT = { light: "no", dark: "yes" } as const;

/** The key text of a screen: its heading and the bottom bar's four buttons (named, with bounds inside the display). */
const keyText = (nodes: A11yNode[], heading: string): A11yNode[] =>
  nodes.filter(
    (n) =>
      n.bounds !== undefined &&
      ((n.cls.endsWith("TextView") && n.text === heading) ||
        (n.cls.endsWith("Button") && ["Inbox", "Today", "Upcoming", "Search"].includes(n.text))),
  );

describe("P3-OT-A11Y-003 key text contrast is at least 4.5:1 in light and dark", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`samples the heading and the bottom bar of Inbox and Today in the ${theme} theme`, async () => {
      await withCase(kit, "P3-OT-A11Y-003", async (c) => {
        c.cleanup.add("night mode", async () => {
          await shell("cmd uimode night no");
        });
        await openApp(browser, kit, "owner");
        await shell(`cmd uimode night ${NIGHT[theme]}`);
        await sleep(5000);
        const low: string[] = [];
        for (const screen of ["Inbox", "Today"] as const) {
          await goTo(screen);
          const png = await screenshot();
          const source = await browser.getPageSource();
          await kit.run.snapshot(browser, `contrast-${theme}-${screen.toLowerCase()}`);
          const nodes = parseNodes(source).filter((n) => n.pkg === PKG);
          const sampled = keyText(nodes, screen);
          assert.ok(sampled.length >= 3, `too few key text nodes on ${screen}: the gate would mean nothing`);
          for (const n of sampled) {
            const b = n.bounds;
            if (b === undefined) continue;
            const box: Box = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
            const r = boxContrast(png, box);
            kit.run.log(
              `${theme} ${screen} "${n.text}": ratio ${r.ratio.toFixed(2)} (fg ${r.fg.join(",")} on bg ${r.bg.join(",")})`,
            );
            if (r.ratio < 4.5) low.push(`${theme} ${screen} "${n.text}" ${r.ratio.toFixed(2)}`);
          }
        }
        assert.deepEqual(low, [], "key text under 4.5:1");
      });
    });
  }
});

/** Regions masked in every picture: the status bar (clock) and the Today view's date line. */
const MASK: Box[] = [
  { left: 0, top: 0, right: 320, bottom: 26 },
  { left: 0, top: 110, right: 320, bottom: 140 },
];
const BASELINES = join(process.cwd(), "tests", "lane-opentodo", "baselines");
/** Start value; the measured run-to-run noise goes in the evidence file and replaces it (D15). */
const NOISE = 0.005;
const THRESHOLD = 0.02;

async function visual(theme: "light" | "dark", name: string): Promise<void> {
  await shell(`cmd uimode night ${NIGHT[theme]}`);
  await sleep(5000);
  const shots: Buffer[] = [];
  for (const screen of ["Inbox", "Today"] as const) {
    await goTo("Upcoming");
    await goTo(screen);
    shots.push(await screenshot());
    await goTo("Upcoming");
    await goTo(screen);
    const again = await screenshot();
    const noise = diffFraction(shots[shots.length - 1] ?? again, again, MASK);
    kit.run.log(`${theme} ${screen}: run-to-run noise ${noise.toFixed(5)} (limit ${String(NOISE)})`);
    assert.ok(noise <= NOISE, `${theme} ${screen} differs from itself by ${noise.toFixed(5)}`);
    const file = join(BASELINES, `${name}-${screen.toLowerCase()}.png`);
    if (existsSync(file)) {
      const diff = diffFraction(readFileSync(file), again, MASK);
      kit.run.log(`${theme} ${screen}: diff against the baseline ${diff.toFixed(5)} (limit ${String(THRESHOLD)})`);
      assert.ok(diff <= THRESHOLD, `${theme} ${screen} differs from its baseline by ${diff.toFixed(5)}`);
    } else {
      const out = join(process.cwd(), "artifacts", "opentodo", "candidates");
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, `${name}-${screen.toLowerCase()}.png`), again);
      kit.run.log(`${theme} ${screen}: no baseline yet, candidate written to artifacts (not compared)`);
    }
  }
}

describe("P3-OT-VIS-001 Today and the task list match their light baselines", () => {
  it("captures Inbox and Today in the light theme and compares them", async () => {
    await withCase(kit, "P3-OT-VIS-001", async (c) => {
      c.cleanup.add("night mode", async () => {
        await shell("cmd uimode night no");
      });
      await openApp(browser, kit, "owner");
      await visual("light", "light");
    });
  });
});

describe("P3-OT-VIS-002 Today and the task list match their dark baselines", () => {
  it("captures Inbox and Today in the dark theme and compares them", async () => {
    await withCase(kit, "P3-OT-VIS-002", async (c) => {
      c.cleanup.add("night mode", async () => {
        await shell("cmd uimode night no");
      });
      await openApp(browser, kit, "owner");
      await visual("dark", "dark");
    });
  });
});
