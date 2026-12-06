import { shell } from "../../oracles/adb.js";

/** Device display, rotation, font scale, night mode and process-death helpers for lane 2. Every setter has a restore. */
export function parseDensity(wmDensity: string): number | undefined {
  const override = /Override density:\s*(\d+)/.exec(wmDensity);
  const physical = /Physical density:\s*(\d+)/.exec(wmDensity);
  const hit = override ?? physical;
  return hit === null ? undefined : Number(hit[1]);
}

export function parseSize(wmSize: string): { width: number; height: number } | undefined {
  const m = /(?:Override|Physical) size:\s*(\d+)x(\d+)/.exec(wmSize);
  return m === null ? undefined : { width: Number(m[1]), height: Number(m[2]) };
}

export async function density(): Promise<number> {
  const d = parseDensity(await shell("wm density"));
  if (d === undefined) throw new Error("wm density gave no density");
  return d;
}

/** Reads a system setting, "null" when unset. */
export async function getSystem(key: string): Promise<string> {
  return (await shell(`settings get system ${key}`)).trim();
}

export async function putSystem(key: string, value: string): Promise<void> {
  await shell(`settings put system ${key} ${value}`);
}

/** Puts a system setting back: a value of "null" means it was unset, so it is deleted. */
export async function restoreSystem(key: string, previous: string): Promise<void> {
  if (previous === "null" || previous === "") await shell(`settings delete system ${key}`);
  else await putSystem(key, previous);
}

export async function setRotation(rotation: 0 | 1 | 2 | 3): Promise<void> {
  await putSystem("accelerometer_rotation", "0");
  await putSystem("user_rotation", String(rotation));
}

export async function setFontScale(scale: string): Promise<void> {
  await putSystem("font_scale", scale);
}

/** Force-stops the package. */
export async function forceStop(pkg: string): Promise<void> {
  await shell(`am force-stop ${pkg}`);
}
