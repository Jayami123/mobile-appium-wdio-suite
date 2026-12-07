import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { screenshot, shell } from "../../../../src/oracles/adb.js";
import type { Kit } from "../../../../src/mobile/opentodo/kit.js";
import type { OtResponse } from "../../../../src/mobile/opentodo/rest.js";
import { parseSyncPull, type SyncPull } from "../../../../src/mobile/opentodo/sync-pull.js";
import { buildSyncBody, type SyncOp } from "../../../../src/mobile/opentodo/sync-ops.js";

/**
 * TEMPORARY discovery helpers for OpenTodo lane 3 (remove before the PR is marked ready). Every probe here RECORDS only:
 * it writes notes, page sources, screenshots and REST answers under artifacts/opentodo/disc, and it never asserts a
 * verdict. A probe with no proven selector stops with a labelled STOP note and returns; nothing is tapped by guess.
 * Titles are sentinels made by the case prefix. No password, passphrase, PIN or token is ever written here.
 */
export const DISC_DIR = join(process.cwd(), "artifacts", "opentodo", "disc");

/** One note line, to the action log and to disc/notes.txt. Callers pass values that hold no secret. */
export function discNote(kit: Kit, label: string, value: string): void {
  discLine(label, value, kit.run.log);
}

/** The same note without a kit, for probes that run with no backend (job disc-c). */
export function discLine(label: string, value: string, log: (line: string) => void = console.log): void {
  mkdirSync(DISC_DIR, { recursive: true });
  const line = `NOTE ${label}: ${value}`;
  appendFileSync(join(DISC_DIR, "notes.txt"), `${line}\n`, "utf8");
  log(line);
}

/** A labelled stop: the probe ends here, nothing is tapped, and the reason is written down. */
export function discStop(kit: Kit, label: string, reason: string): void {
  discNote(kit, `STOP ${label}`, `no proven selector, the probe ends here: ${reason}`);
}

/** Page source of the current screen into disc/<name>.xml, and a screenshot into disc/<name>.png. */
export async function discDump(browser: WebdriverIO.Browser, name: string): Promise<string> {
  mkdirSync(DISC_DIR, { recursive: true });
  const source = await browser.getPageSource();
  writeFileSync(join(DISC_DIR, `${name}.xml`), source, "utf8");
  try {
    writeFileSync(join(DISC_DIR, `${name}.png`), await screenshot());
  } catch {
    writeFileSync(join(DISC_DIR, `${name}.png.missing`), "screenshot unavailable\n", "utf8");
  }
  return source;
}

/** The sync exchange as device B: the runner posts its ops and reads the answer. The cookie never leaves this module. */
export async function postSync(
  kit: Kit,
  pair: string,
  device: string,
  cursor: number,
  ops: readonly SyncOp[],
): Promise<OtResponse> {
  const r = await kit.rest.request(
    "POST",
    "/api/v1/sync",
    { kind: "cookie", pair },
    buildSyncBody(device, cursor, ops),
  );
  return { status: r.status, body: r.body };
}

/** Pull only (no ops), from cursor 0: every op of every other device, with its `ts` and `device`. */
export async function pullAll(kit: Kit, pair: string, device: string): Promise<SyncPull> {
  return parseSyncPull((await postSync(kit, pair, device, 0, [])).body);
}

/** The id of a task from a create or get answer. */
export function idOf(body: unknown): string | undefined {
  const id = typeof body === "object" && body !== null ? (body as { id?: unknown }).id : undefined;
  return typeof id === "string" ? id : undefined;
}

/** First line of a shell command's output, for notes. */
export async function firstLineOf(command: string): Promise<string> {
  return ((await shell(`${command}; true`)).split(/\r?\n/)[0] ?? "").trim();
}
