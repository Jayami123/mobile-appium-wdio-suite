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
  await adb(["root"]);
  await adb(["wait-for-device"]);
  if (!(await shell("id")).includes("uid=0")) throw new Error("install CA: adb shell is not root");
  await adb(["push", caCertPath, `/data/local/tmp/${hash}.0`]);
  await shell(
    `mkdir -p ${dir} && cp /data/local/tmp/${hash}.0 ${dir}/${hash}.0 && chown system:system ${dir}/${hash}.0 && chmod 644 ${dir}/${hash}.0 && restorecon ${dir}/${hash}.0`,
  );
  await shell(`rm -f /data/local/tmp/${hash}.0`);
  const ok = caListingOk(await shell(`ls -laZ ${dir}/${hash}.0`), hash);
  log(`user CA written, subject hash ${hash}: ${ok ? "owner system, mode 644" : "NOT OK"}`);
  if (!ok) throw new Error("install CA: file missing or wrong owner or mode");
}
