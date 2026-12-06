import { adb } from "../../oracles/adb.js";

/**
 * FLAG_SECURE per app window, read from `dumpsys window windows`: each "Window #n Window{... <package>/<activity>}" block, and
 * the `fl=` attribute line inside it (spike G3 saw SECURE there). Fail safe: a block with no readable `fl=` is not secure.
 */
export interface WindowFlags {
  readonly window: string;
  readonly secure: boolean;
  readonly flagsLine: string;
}

export function appWindows(dumpsys: string, pkg: string): WindowFlags[] {
  const blocks = dumpsys.split(/\n(?=\s*Window #\d+ )/);
  const out: WindowFlags[] = [];
  for (const block of blocks) {
    const head = /^\s*Window #\d+ Window\{[0-9a-f]+ u\d+ ([^}\n]*)\}/.exec(block);
    if (head === null || !(head[1] ?? "").startsWith(`${pkg}/`)) continue;
    const fl = /\bfl=([^\n}]*)/.exec(block);
    const flags = fl?.[1] ?? "";
    out.push({ window: head[1] ?? "", secure: /(^|\s)SECURE(\s|$)/.test(flags), flagsLine: flags.trim() });
  }
  return out;
}

/** The app's top window secure state: true only when every app window found is secure and at least one was found. */
export function allSecure(windows: readonly WindowFlags[]): boolean {
  return windows.length > 0 && windows.every((w) => w.secure);
}

/** The app's windows right now, through `dumpsys window windows`. */
export async function readAppWindows(pkg: string): Promise<WindowFlags[]> {
  return appWindows((await adb(["shell", "dumpsys", "window", "windows"], 30_000)).toString("utf8"), pkg);
}
