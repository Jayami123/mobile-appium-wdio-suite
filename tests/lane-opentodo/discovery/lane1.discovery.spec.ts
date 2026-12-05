import { browser } from "@wdio/globals";
import { shell } from "../../../src/oracles/adb.js";
import { emulatorUrl } from "../../../src/fixtures/product-seed.js";
import { launchFresh } from "../../../src/mobile/device.js";
import { FaultProxy, OT_PROXY_PORT, type ProxyEntry } from "../../../src/mobile/opentodo/fault-proxy.js";
import { waitForeground } from "../../../src/mobile/opentodo/foreground.js";
import { OtRest, taskRefs } from "../../../src/mobile/opentodo/rest.js";
import { runPrefix } from "../../../src/mobile/opentodo/sentinel.js";
import { readOtSeed, smokeSeedFor } from "../../../src/mobile/opentodo/seed.js";
import { connectSteps, OT_HANDLERS, settingsSteps, signInSteps } from "../../../src/mobile/opentodo/screens.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { SmokeRun } from "../../../src/mobile/smoke-run.js";
import { tapOn } from "../../../src/mobile/typing.js";

/**
 * TEMPORARY discovery for OpenTodo lane 1 (plan note docs/plans/2026-12-06-p3-ot-lane1.md, "Needs from discovery").
 * It records what the app and the server do and asserts nothing: every probe is wrapped, a failed probe is logged by its
 * name and the walk goes on. It is removed before the pull request is marked ready (CLAUDE.md probe exception).
 * Logged: statuses, field NAMES, file NAMES, counts and timings. Never a body, a header, a cookie or a credential.
 */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const first = (error: unknown): string =>
  error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown";
const names = (body: unknown): string =>
  typeof body === "object" && body !== null ? Object.keys(body).join(",") : typeof body;
const DATA = "/data/data/app.opentodo";

describe("P3-OT lane 1 discovery (records, never asserts)", () => {
  it("walks every lane 1 flow", async () => {
    const run = new SmokeRun("opentodo");
    const t0 = Date.now();
    const probe = async (name: string, fn: () => Promise<string | undefined>): Promise<void> => {
      run.log(`probe: ${name}`);
      const started = Date.now();
      try {
        const note = await fn();
        run.log(`probe ${name}: ${note ?? "done"} (${String(Date.now() - started)} ms)`);
      } catch (error) {
        run.log(`probe ${name} FAILED: ${first(error)} (${String(Date.now() - started)} ms)`);
      }
    };
    const proxyLog = (proxy: FaultProxy, from: number, label: string): void => {
      const rows = proxy.entries.slice(from).map((e: ProxyEntry) => {
        return `+${String(Math.round((e.at - t0) / 1000))}s ${e.method} ${e.path}${e.hasQuery ? "?" : ""} ${String(e.status)} ${String(e.ms)}ms ${e.action}`;
      });
      run.log(`proxy ${label}: ${String(rows.length)} request(s)`);
      for (const row of rows) run.log(`  proxy ${row}`);
    };

    const runId = process.env["GITHUB_RUN_ID"] ?? "local";
    const seed = readOtSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "opentodo");
    const common = { handlers: run.watch(OT_HANDLERS), log: run.log };
    const prefix = runPrefix(runId, "disc");
    const direct = new OtRest({ baseUrl: seed.baseUrl });
    const owner = direct.asToken(seed.users.owner.apiToken);
    const proxy = new FaultProxy({ target: new URL(seed.baseUrl), port: OT_PROXY_PORT });
    await proxy.start();
    run.log(
      `proxy listening on 127.0.0.1:${String(OT_PROXY_PORT)}; server publicUrl ${seed.publicUrl}; baseUrl ${seed.baseUrl}`,
    );
    const made: { tasks: string[]; projects: string[] } = { tasks: [], projects: [] };
    let projectId = "";

    await probe("rest-status", async () => {
      const r = await direct.authStatus();
      const m = await owner.me();
      return `auth/status ${String(r.status)} fields [${names(r.body)}]; me ${String(m.status)} fields [${names(m.body)}]`;
    });
    await probe("rest-seed-data", async () => {
      const task = await owner.createTask({ title: `${prefix}-1` });
      const id =
        (task.body as { id?: string; task?: { id?: string } } | undefined)?.id ??
        (task.body as { task?: { id?: string } } | undefined)?.task?.id;
      if (typeof id === "string") made.tasks.push(id);
      const links = await owner.createTask({
        title: `${prefix}-links`,
        description:
          "javascript:void(1) file:///etc/hosts intent://x#Intent;scheme=http;end data:text/plain,hi opentodo://sso?code=a&state=b",
      });
      const lid =
        (links.body as { id?: string; task?: { id?: string } } | undefined)?.id ??
        (links.body as { task?: { id?: string } } | undefined)?.task?.id;
      if (typeof lid === "string") made.tasks.push(lid);
      const project = await owner.createProject({ name: `${prefix}-proj`, color: "#336699" });
      const pid =
        (project.body as { id?: string; project?: { id?: string } } | undefined)?.id ??
        (project.body as { project?: { id?: string } } | undefined)?.project?.id;
      if (typeof pid === "string") {
        projectId = pid;
        made.projects.push(pid);
      }
      const list = await owner.listTasks();
      return `createTask ${String(task.status)} fields [${names(task.body)}]; links task ${String(links.status)}; createProject ${String(project.status)} fields [${names(project.body)}]; list ${String(list.status)} tasks ${String(taskRefs(list.body).length)}`;
    });
    await probe("rest-membership-and-public-link", async () => {
      if (projectId === "") return "no project";
      const add = await owner.addMember(projectId, seed.users.memberB.email, "editor");
      const role = await owner.setMemberRole(projectId, seed.users.memberB.userId, "viewer");
      const link = await owner.createPublicLink(projectId, { rights: "read", name: `${prefix}-link`, layout: "list" });
      const listed = await owner.listPublicLinks(projectId);
      return `addMember ${String(add.status)} [${names(add.body)}]; setRole ${String(role.status)}; createPublicLink ${String(link.status)} [${names(link.body)}]; listPublicLinks ${String(listed.status)} [${names(listed.body)}]`;
    });
    await probe("rest-as-memberB-sees-owner-project", async () => {
      const b = direct.asToken(seed.users.memberB.apiToken);
      const list = await b.listTasks();
      const direct404 = made.tasks[0] === undefined ? undefined : await b.updateTask(made.tasks[0], { title: "x" });
      return `memberB list ${String(list.status)} tasks ${String(taskRefs(list.body).length)}; memberB PATCH owner task ${String(direct404?.status)}`;
    });
    await probe("rest-session-routes-on-memberA", async () => {
      const s = await direct.login(seed.users.memberA.email, seed.users.memberA.password);
      const re = await s.reauth();
      const status = await direct.authStatus(s.cookiePair);
      return `login ok; reauth ${String(re.status)}; auth/status with cookie ${String(status.status)} fields [${names(status.body)}]`;
    });

    await probe("device-root", async () => `id: ${(await shell("id")).trim().split(" ")[0] ?? ""}`);
    await run.step(browser, {
      name: "launch",
      run: async () => {
        await launchFresh(browser, app, run.log);
        return "launched";
      },
    });
    const viaProxy = smokeSeedFor(seed, "owner", `http://127.0.0.1:${String(OT_PROXY_PORT)}`);
    run.log(`app is pointed at ${emulatorUrl(viaProxy.baseUrl)}`);
    let signedIn = false;
    await probe("connect-and-sign-in-through-the-proxy", async () => {
      for (const step of connectSteps(browser, viaProxy, common)) await run.step(browser, step);
      for (const step of signInSteps(browser, viaProxy, common)) await run.step(browser, step);
      const taskList = settingsSteps(browser, viaProxy, common)[0];
      if (taskList !== undefined) await run.step(browser, taskList);
      signedIn = true;
      return `overlays: ${run.fired.join(", ") || "none"}`;
    });
    proxyLog(proxy, 0, "after sign-in");
    await run.snapshot(browser, "task-list-after-sign-in");

    await probe("seeded-task-marker", async () => {
      const sel = `android=new UiSelector().textContains("${prefix}-1")`;
      const started = Date.now();
      await waitReady(browser, async () => browser.$(sel).isExisting(), {
        what: "seeded task on screen",
        timeoutMs: 30_000,
      });
      return `seeded title visible after ${String(Date.now() - started)} ms`;
    });
    await probe("data-directory-listing", async () => {
      const all = (await shell(`find ${DATA} -type f 2>/dev/null`)).split(/\r?\n/).filter((l) => l.startsWith(DATA));
      run.log(`data files: ${String(all.length)}`);
      for (const f of all.slice(0, 200)) run.log(`  file ${f.slice(DATA.length + 1)}`);
      const cookieHolders = (await shell(`grep -rl opentodo_session ${DATA} 2>/dev/null`))
        .split(/\r?\n/)
        .filter((l) => l !== "");
      const sentinelHolders = (await shell(`grep -rl ${prefix}-1 ${DATA} 2>/dev/null`))
        .split(/\r?\n/)
        .filter((l) => l !== "");
      const sqlite = (await shell("which sqlite3 2>/dev/null || echo none")).trim();
      return `files holding the cookie name: [${cookieHolders.map((f) => f.slice(DATA.length + 1)).join(", ")}]; files holding the seeded title: [${sentinelHolders.map((f) => f.slice(DATA.length + 1)).join(", ")}]; sqlite3: ${sqlite}`;
    });
    await probe("widget-and-alarms", async () => {
      const widget = (await shell("dumpsys appwidget 2>/dev/null | grep -c app.opentodo")).trim();
      const alarms = (await shell("dumpsys alarm 2>/dev/null | grep -c app.opentodo")).trim();
      return `appwidget lines naming the package: ${widget}; alarm lines naming the package: ${alarms}`;
    });

    await probe("status-check-cadence", async () => {
      const from = proxy.entries.length;
      const startedAt = Date.now();
      await sleep(60_000);
      proxyLog(proxy, from, "60 s idle in the foreground");
      const fromBg = proxy.entries.length;
      await shell("input keyevent 3");
      await sleep(20_000);
      await shell(`am start -n ${app.appPackage}/${app.appActivity}`);
      await waitForeground(browser, app.appPackage, 30_000);
      await sleep(20_000);
      proxyLog(proxy, fromBg, "20 s in the background, then resume and 20 s");
      return `observed for ${String(Math.round((Date.now() - startedAt) / 1000))} s`;
    });

    await probe("link-001-forged-sso", async () => {
      const from = proxy.entries.length;
      await shell(
        'am start -a android.intent.action.VIEW -d "opentodo://sso?code=forgedcode&state=forgedstate" app.opentodo',
      );
      await sleep(10_000);
      await run.snapshot(browser, "after-forged-sso");
      proxyLog(proxy, from, "after the forged opentodo://sso link");
      return `foreground: ${(await shell("dumpsys window windows | grep mCurrentFocus")).trim().slice(0, 120)}`;
    });

    await probe("task-add-ui", async () => {
      await tapOn(browser, 'android=new UiSelector().className("android.widget.Button").text("Add task")', {
        ...common,
        name: "add-task",
      });
      await sleep(3000);
      await run.snapshot(browser, "add-task-open");
      await shell("input keyevent 4");
      await sleep(1500);
      await run.snapshot(browser, "after-back-from-add-task");
      return "dumped";
    });
    await probe("note-with-links-ui", async () => {
      await tapOn(browser, `android=new UiSelector().textContains("${prefix}-links")`, {
        ...common,
        name: "open-links-task",
      });
      await sleep(3000);
      await run.snapshot(browser, "links-task-open");
      return "dumped";
    });
    await probe("offline-block", async () => {
      proxy.setMode("block");
      await sleep(15_000);
      await run.snapshot(browser, "offline-blocked");
      proxy.setMode("pass");
      return "blocked for 15 s, then restored";
    });
    await probe("settings-and-change-server", async () => {
      await shell("input keyevent 4");
      for (const step of settingsSteps(browser, viaProxy, common).slice(1)) await run.step(browser, step);
      const change = await browser.$('android=new UiSelector().textContains("Change server")').isExisting();
      return `"Change server" present on the settings page: ${String(change)}`;
    });

    await probe("rest-roles-and-deactivation", async () => {
      const s = await direct.login(seed.users.owner.email, seed.users.owner.password);
      const re = await s.reauth();
      const off = await s.deactivateUser(seed.users.memberB.userId);
      const on = await s.reactivateUser(seed.users.memberB.userId);
      return `owner reauth ${String(re.status)}; deactivate memberB ${String(off.status)}; reactivate ${String(on.status)}`;
    });

    await probe("sign-out-everywhere-while-open", async () => {
      if (!signedIn) return "not signed in, skipped";
      const s = await direct.login(seed.users.owner.email, seed.users.owner.password);
      await s.reauth();
      const from = proxy.entries.length;
      const out = await s.signOutEverywhere();
      run.log(`sign-out-everywhere: ${String(out.status)}`);
      for (const secs of [15, 30, 45]) {
        await sleep(15_000);
        run.log(
          `after ${String(secs)} s: focus ${(await shell("dumpsys window windows | grep mCurrentFocus")).trim().slice(0, 100)}`,
        );
      }
      await run.snapshot(browser, "after-sign-out-everywhere");
      proxyLog(proxy, from, "after sign-out-everywhere");
      const left = (await shell(`grep -rl ${prefix}-1 ${DATA} 2>/dev/null`)).split(/\r?\n/).filter((l) => l !== "");
      return `files still holding the seeded title: [${left.map((f) => f.slice(DATA.length + 1)).join(", ")}]`;
    });

    await probe("cleanup", async () => {
      const admin = await direct.login(seed.users.owner.email, seed.users.owner.password).catch(() => undefined);
      if (admin === undefined) return "owner login failed after sign-out-everywhere";
      let removed = 0;
      for (const id of made.tasks) {
        await admin.deleteTask(id);
        await admin.purgeTask(id);
        removed += 1;
      }
      for (const id of made.projects) {
        await admin.deleteProject(id);
        await admin.purgeProject(id);
        removed += 1;
      }
      return `removed ${String(removed)} item(s)`;
    });
    await proxy.stop();
    run.log(`discovery finished after ${String(Math.round((Date.now() - t0) / 1000))} s`);
  });
});
