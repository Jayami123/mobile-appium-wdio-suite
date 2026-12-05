import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { adb, shell } from "../oracles/adb.js";
import { waitReady } from "./ready.js";
import type { AppIdentity } from "./pins.js";

const execFileAsync = promisify(execFile);

/** Fresh start: stop, clear data, clear logcat, launch with `am start -W`, wait for the package to take the focus. */
export async function launchFresh(
  browser: WebdriverIO.Browser,
  app: AppIdentity,
  log: (line: string) => void,
): Promise<void> {
  await shell(`am force-stop ${app.appPackage}`);
  await shell(`pm clear ${app.appPackage}`);
  await adb(["logcat", "-c"]);
  log(`launch: ${(await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`)).trim()}`);
  await waitReady(browser, async () => (await browser.getCurrentPackage()) === app.appPackage, {
    what: `${app.appPackage} in the foreground`,
    timeoutMs: 90_000,
  });
}

/** Turns off the keyboard's contacts prompt before launch, as far as adb allows. The dialog handler still runs. */
export async function disableImeContactsPrompt(log: (line: string) => void): Promise<void> {
  const ime = (await shell("settings get secure default_input_method")).trim();
  const pkg = ime.includes("/") ? ime.split("/")[0] : undefined;
  if (pkg === undefined) {
    log("ime contacts prompt: no ime package found");
    return;
  }
  for (const [label, command] of [
    ["revoke", `pm revoke ${pkg} android.permission.READ_CONTACTS`],
    ["user-fixed", `pm set-permission-flags ${pkg} android.permission.READ_CONTACTS user-fixed`],
    ["appops-ignore", `appops set ${pkg} READ_CONTACTS ignore`],
  ] as const) {
    try {
      await shell(command);
      log(`ime contacts prompt: ${label} ok`);
    } catch {
      log(`ime contacts prompt: ${label} failed`);
    }
  }
}

/** True when `ls -laZ <dir>/<hash>.0` shows the user CA written with owner system and mode 644. */
export function caListingOk(listing: string, hash: string): boolean {
  return new RegExp(`^-rw-r--r--\\s+\\d+\\s+system\\s+system\\s+\\S+\\s+.*${hash}\\.0\\s*$`, "m").test(listing.trim());
}

/** Retry numbers for `adb root`. Defaults chosen by the spike prompt (D5), not taken from the repo's history. */
export const ADB_ROOT_ATTEMPTS = 3;
export const ADB_ROOT_DELAY_MS = 2_000;

export interface AdbRootDeps {
  /** Runs adb with the arguments and resolves with its output. On failure it rejects with an Error that holds adb's own text. */
  run(args: readonly string[]): Promise<string>;
  sleep(ms: number): Promise<void>;
}

/** Runs adb and keeps whatever it printed, on success and on failure. An adb error line holds no credential. */
function runAdbKeepingText(args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("adb", [...args], { encoding: "utf8", timeout: 60_000 }, (error, stdout, stderr) => {
      const text = `${stdout}${stderr}`.trim();
      if (error) reject(new Error(`${error.message}${text === "" ? "" : ` | output: ${text}`}`));
      else resolve(text);
    });
  });
}

const ADB_ROOT_DEPS: AdbRootDeps = {
  run: runAdbKeepingText,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * `adb root`, then `adb wait-for-device`, then `adb shell id` must show uid=0. adbd can still be restarting a few seconds
 * after the emulator reports booted (run 47547219586, attempt 1), so the whole sequence is retried a bounded number of
 * times. The text of every attempt is logged and kept in the thrown error. An `id` without uid=0 is a failed attempt.
 */
export async function enableAdbRoot(
  log: (line: string) => void,
  deps: AdbRootDeps = ADB_ROOT_DEPS,
  attempts: number = ADB_ROOT_ATTEMPTS,
  delayMs: number = ADB_ROOT_DELAY_MS,
): Promise<void> {
  const failures: string[] = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const rootOut = await deps.run(["root"]);
      await deps.run(["wait-for-device"]);
      const id = await deps.run(["shell", "id"]);
      if (id.includes("uid=0")) {
        log(`adb root: ok on attempt ${String(attempt)} of ${String(attempts)}`);
        return;
      }
      throw new Error(`adb shell id did not show uid=0 (root said: ${rootOut}; id said: ${id})`);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      failures.push(`attempt ${String(attempt)}: ${text}`);
      log(`adb root: attempt ${String(attempt)} of ${String(attempts)} failed: ${text}`);
      if (attempt < attempts) await deps.sleep(delayMs);
    }
  }
  throw new Error(`install CA: adb root failed after ${String(attempts)} attempts. ${failures.join(" ; ")}`);
}

/**
 * Writes the harness CA (public certificate only) into the emulator's user certificate store as root. Needs an emulator
 * image with `adb root`. Element X v26.11.1 trusted a CA written this way (run 47191427051).
 * Only the Element X lane uses it; that lane is not run in CI (blocked by PRODUCT BUG P3-EX-BUG-001).
 */
export async function installUserCa(caCertPath: string, log: (line: string) => void): Promise<void> {
  const { stdout } = await execFileAsync("openssl", ["x509", "-in", caCertPath, "-subject_hash_old", "-noout"]);
  const hash = stdout.trim();
  if (!/^[0-9a-f]{8}$/.test(hash)) throw new Error("install CA: openssl did not return a subject hash");
  const dir = "/data/misc/user/0/cacerts-added";
  await enableAdbRoot(log);
  await adb(["push", caCertPath, `/data/local/tmp/${hash}.0`]);
  await shell(
    `mkdir -p ${dir} && cp /data/local/tmp/${hash}.0 ${dir}/${hash}.0 && chown system:system ${dir}/${hash}.0 && chmod 644 ${dir}/${hash}.0 && restorecon ${dir}/${hash}.0`,
  );
  await shell(`rm -f /data/local/tmp/${hash}.0`);
  const ok = caListingOk(await shell(`ls -laZ ${dir}/${hash}.0`), hash);
  log(`user CA written, subject hash ${hash}: ${ok ? "owner system, mode 644" : "NOT OK"}`);
  if (!ok) throw new Error("install CA: file missing or wrong owner or mode");
}
