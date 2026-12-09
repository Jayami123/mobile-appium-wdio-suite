/**
 * WebdriverIO 10.2.0 test-runner configuration for the P3 lanes: Appium 3.9.1 with appium-uiautomator2-driver 8.7.3,
 * started by @wdio/appium-service, so local and CI runs use one configuration. Run with `--suite <name>`; the suite
 * picks the lane, and the lane picks the app from apps/pins.json.
 *
 * The Nextcloud and Joplin foundation smoke still runs on node:test and only reads the constants below. Its selectors
 * and coordinates have evidence references in docs/evidence/lane0-spike.md.
 */
import { join } from "node:path";
import { SevereServiceError } from "webdriverio";
import { Evidence } from "./src/fixtures/evidence.js";
import { captureFailure } from "./src/mobile/capture.js";
import { laneFromArgv, parseLane, type Lane } from "./src/mobile/lane.js";
import { readAppIdentity } from "./src/mobile/pins.js";
import { prepareDevice } from "./src/mobile/prepare.js";
import { captureThreadStacks } from "./src/mobile/threads.js";

export const APPIUM = {
  hostname: "127.0.0.1",
  port: 4723,
  path: "/",
} as const;

/** The emulator reaches the harness Nextcloud through 10.0.2.2. The runner reaches it on 127.0.0.1. */
export const NEXTCLOUD_ORIGIN_FROM_EMULATOR = "http://10.0.2.2:8080";
export const NEXTCLOUD_ORIGIN_FROM_RUNNER = "http://127.0.0.1:8080";

/** Pinned identities. Confirmed by aapt2 dump badging in run 46176424517 (artifact p3-lane0-probe-recon-46176424517). */
export const NEXTCLOUD_APP = {
  appPackage: "com.nextcloud.client",
  appActivity: "com.nmc.android.ui.LauncherActivity",
} as const;

export const JOPLIN_APP = {
  appPackage: "net.cozic.joplin",
  appActivity: "net.cozic.joplin.MainActivity",
} as const;

export function sessionCapabilities(app: { appPackage: string; appActivity: string }): Record<string, unknown> {
  return {
    platformName: "Android",
    "appium:automationName": "UiAutomator2",
    "appium:deviceName": "emulator-5554",
    "appium:appPackage": app.appPackage,
    "appium:appActivity": app.appActivity,
    "appium:noReset": true,
    "appium:newCommandTimeout": 180,
    "appium:autoGrantPermissions": true,
  };
}

// The launcher sees --suite; the workers inherit the lane through the environment.
const lane: Lane | undefined = laneFromArgv(process.argv) ?? parseLane(process.env["P3_LANE"]);
if (lane !== undefined) process.env["P3_LANE"] = lane;
const artifacts = join(process.cwd(), "artifacts", lane ?? "no-lane");

function capabilities(): WebdriverIO.Capabilities[] {
  if (lane === undefined) return [];
  // The specs clear the app data and launch the app themselves.
  return [{ ...sessionCapabilities(readAppIdentity(process.cwd(), lane)), "appium:autoLaunch": false }];
}

/** Lanes whose failures take the app's thread stacks (they need the root shell that onPrepare sets up). */
const STACK_LANES: readonly Lane[] = ["elementx", "artefact", "bitwarden"];

/** The app's thread stacks, first, while whatever failed may still be stuck. */
async function stacks(dir: string): Promise<void> {
  if (lane === undefined || !STACK_LANES.includes(lane)) return;
  const { appPackage } = readAppIdentity(process.cwd(), lane);
  const actions = new Evidence(join(artifacts, "run"));
  await captureThreadStacks(dir, appPackage, (line) => {
    actions.log(line);
    console.log(line);
  });
}

async function capture(name: string): Promise<void> {
  const { browser } = await import("@wdio/globals");
  const dir = join(artifacts, `failure-${name.replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 60)}`);
  await stacks(dir);
  await captureFailure(dir, {
    pageSource: async () => browser.getPageSource(),
  });
}

export const config: WebdriverIO.Config = {
  runner: "local",
  hostname: APPIUM.hostname,
  port: APPIUM.port,
  path: APPIUM.path,
  specs: [],
  suites: {
    ex: ["./tests/lane-elementx/elementx.smoke.spec.ts"],
    ot: ["./tests/lane-opentodo/opentodo.smoke.spec.ts"],
    bw: ["./tests/lane-bitwarden/bitwarden.smoke.spec.ts"],
    "bw-l1-lock": ["./tests/lane-bitwarden/bitwarden.lock.spec.ts"],
    "bw-l1-server": ["./tests/lane-bitwarden/bitwarden.server.spec.ts"],
    "bw-l1-rate": ["./tests/lane-bitwarden/bitwarden.rate.spec.ts"],
    "bw-l2-masvs": ["./tests/lane-bitwarden/bitwarden.masvs.spec.ts"],
    "bw-l2-screen": ["./tests/lane-bitwarden/bitwarden.screen.spec.ts"],
    "bw-l2-net": ["./tests/lane-bitwarden/bitwarden.net.spec.ts"],
    // Bitwarden lane 3 cases (permanent). Each is a plain assertion of its case list oracle.
    "bw-l3-sync-001": ["./tests/lane-bitwarden/lane3/sync-001.spec.ts"],
    "bw-l3-sync-002": ["./tests/lane-bitwarden/lane3/sync-002.spec.ts"],
    "bw-l3-leak-001": ["./tests/lane-bitwarden/lane3/leak-001.spec.ts"],
    "bw-l3-backup": ["./tests/lane-bitwarden/lane3/backup-001.spec.ts"],
    "bw-l3-leak-002": ["./tests/lane-bitwarden/lane3/leak-002.spec.ts"],
    "bw-l3-intent-001": ["./tests/lane-bitwarden/lane3/intent-001.spec.ts"],
    "bw-l3-intent-002": ["./tests/lane-bitwarden/lane3/intent-002.spec.ts"],
    "bw-l3-autofill": [
      "./tests/lane-bitwarden/lane3/autofill-001.spec.ts",
      "./tests/lane-bitwarden/lane3/autofill-002.spec.ts",
    ],
    // TEMPORARY discovery for Bitwarden lane 3 (record only). Remove with the disc jobs before the PR is marked ready.
    af: ["./tests/lane-artefact/artefact.smoke.spec.ts"],
    "af-l1-file-pdf": ["./tests/lane-artefact/lane1/file-picker.pdf.spec.ts"],
    "af-l1-file-docx": ["./tests/lane-artefact/lane1/file-picker.docx.spec.ts"],
    "af-l1-file-xlsx": ["./tests/lane-artefact/lane1/file-picker.xlsx.spec.ts"],
    "af-l1-file-pptx": ["./tests/lane-artefact/lane1/file-picker.pptx.spec.ts"],
    "af-l1-file-routes-a": ["./tests/lane-artefact/lane1/file-routes.a.spec.ts"],
    "af-l1-file-routes-b": ["./tests/lane-artefact/lane1/file-routes.b.spec.ts"],
    "af-l1-file-big": ["./tests/lane-artefact/lane1/file-big.spec.ts"],
    "af-l1-state": ["./tests/lane-artefact/lane1/state-001.spec.ts", "./tests/lane-artefact/lane1/state-002.spec.ts"],
    "af-l1-race": ["./tests/lane-artefact/lane1/race-001.spec.ts"],
    "af-l1-kill": ["./tests/lane-artefact/lane1/kill-002.spec.ts", "./tests/lane-artefact/lane1/kill-001.spec.ts"],
    "af-l1-smoke": ["./tests/lane-artefact/lane1/smoke-002.spec.ts"],
    "af-l2-masvs1": ["./tests/lane-artefact/lane2/masvs-001.spec.ts"],
    "af-l2-masvs2": ["./tests/lane-artefact/lane2/masvs-002.spec.ts", "./tests/lane-artefact/lane2/lock-001.spec.ts"],
    "af-l2-net": ["./tests/lane-artefact/lane2/net-001.spec.ts"],
    "af-l2-race": ["./tests/lane-artefact/lane2/race-002.spec.ts"],
    "af-l2-a11y-names": ["./tests/lane-artefact/lane2/a11y-001.spec.ts"],
    "af-l2-a11y-targets": ["./tests/lane-artefact/lane2/a11y-002.spec.ts"],
    "af-l3-pdfact": ["./tests/lane-artefact/lane3/pdfact.spec.ts"],
    "af-l3-backup": ["./tests/lane-artefact/lane3/backup.spec.ts"],
    "af-l3-leak": ["./tests/lane-artefact/lane3/leak.spec.ts"],
    // P3-AF-LEAK-002, P3-AF-INTENT-001, P3-AF-XXE-001 and P3-AF-ZIP-001, P3-AF-PDFJS-001 (lane 4). Each case has its own
    // job; the PDFJS bombs are split (docs/plans/2026-12-07-p3-af-lane4.md).
    "af-l4-leak002": ["./tests/lane-artefact/lane4/leak002.spec.ts"],
    "af-l4-intent": ["./tests/lane-artefact/lane4/intent001.spec.ts"],
    "af-l4-office": ["./tests/lane-artefact/lane4/xxe001.spec.ts", "./tests/lane-artefact/lane4/zip001.spec.ts"],
    "af-l4-pdfjs-pre": ["./tests/lane-artefact/lane4/pdfjs-pre.spec.ts"],
    "af-l4-pdfjs-a": ["./tests/lane-artefact/lane4/pdfjs-a.spec.ts"],
    "af-l4-pdfjs-c": ["./tests/lane-artefact/lane4/pdfjs-c.spec.ts"],
    "af-l4-redos-outline": ["./tests/lane-artefact/lane4/redos-outline.spec.ts"],
    "af-l4-redos-title": ["./tests/lane-artefact/lane4/redos-title.spec.ts"],
    "af-l4-redos-control": ["./tests/lane-artefact/lane4/redos-control.spec.ts"],
    // OpenTodo lane 1. These names are unknown to laneFromArgv, so the jobs set P3_LANE=opentodo.
    "ot-l1-core": ["./tests/lane-opentodo/lane1/core.spec.ts"],
    "ot-l1-sess": ["./tests/lane-opentodo/lane1/sess.spec.ts"],
    "ot-l1-account": ["./tests/lane-opentodo/lane1/account.spec.ts"],
    "ot-l1-member": ["./tests/lane-opentodo/lane1/member.spec.ts"],
    "ot-l2-masvs": ["./tests/lane-opentodo/lane2/masvs.spec.ts"],
    "ot-l2-net": ["./tests/lane-opentodo/lane2/net.spec.ts"],
    "ot-l2-ui": ["./tests/lane-opentodo/lane2/ui.spec.ts"],
    "ot-l3-sync002": ["./tests/lane-opentodo/lane3/sync-002.spec.ts"],
    "ot-l3-sync001": ["./tests/lane-opentodo/lane3/sync-001.spec.ts"],
    "ot-l3-leak002": ["./tests/lane-opentodo/lane3/leak-002.spec.ts"],
    "ot-l3-sync003": ["./tests/lane-opentodo/lane3/sync-003.spec.ts"],
    "ot-l3-notif001": ["./tests/lane-opentodo/lane3/notif-001.spec.ts"],
    "ot-l3-intent001": ["./tests/lane-opentodo/lane3/intent-001.spec.ts"],
    "ot-l3-backup001": ["./tests/lane-opentodo/lane3/backup-001.spec.ts"],
    "ot-l3-leak001": ["./tests/lane-opentodo/lane3/leak-001.spec.ts"],
  },
  maxInstances: 1,
  capabilities: capabilities(),
  services: [
    [
      "appium",
      {
        args: {
          address: APPIUM.hostname,
          port: APPIUM.port,
          log: join(artifacts, "appium-server.log"),
          logLevel: "info:debug",
          logTimestamp: true,
        },
        appiumStartTimeout: 90_000,
      },
    ],
  ],
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 660_000 },
  reporters: ["spec"],
  logLevel: "warn",
  waitforTimeout: 20_000,
  waitforInterval: 1000,
  // Creating a UiAutomator2 session installs its server first, which takes a while on a cold emulator.
  connectionRetryTimeout: 180_000,
  // The tolerant wait owns retrying, so one 10 s root-node stall costs about 10 s and not four times that.
  connectionRetryCount: 0,
  // Runs in the launcher, before any worker and so before any Appium session. Only a SevereServiceError stops the run.
  onPrepare: async () => {
    if (lane === undefined) return;
    const actions = new Evidence(join(artifacts, "run"));
    const log = (line: string): void => {
      actions.log(line);
      console.log(line);
    };
    try {
      await prepareDevice(lane, log);
    } catch (error) {
      const reason = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown";
      log(`device preparation failed: ${reason}`);
      throw new SevereServiceError(`device preparation failed: ${reason}`);
    }
  },
  afterTest: async (test, _context, result) => {
    if (!result.passed) await capture(test.title);
  },
  afterHook: async (test, _context, result) => {
    if (!result.passed) await capture(`hook-${test.title}`);
  },
  onWorkerEnd: async (_cid, exitCode) => {
    // Covers a dead session or worker: adb only.
    if (exitCode === 0) return;
    const dir = join(artifacts, "failure-worker-exit");
    await stacks(dir);
    await captureFailure(dir);
  },
};
