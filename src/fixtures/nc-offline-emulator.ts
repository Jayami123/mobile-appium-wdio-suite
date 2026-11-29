/**
 * Lane 1 (nc-offline-sync) emulator controls. Thin adb wrappers around the pure builders in src/oracles/nc-offline-*.ts.
 * Every change is undone by the caller in a finally block, and the caller proves the state afterwards.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adb, shell } from "../oracles/adb.js";
import {
  AIRPLANE_CUT,
  DEVICE_REQUEST_PATH,
  isAirplaneOn,
  parseRawGet,
  rawGetRequest,
  rawGetShellCommand,
  type RawGetResult,
} from "../oracles/nc-offline-network.js";
import { DEEP_IDLE, parseDeepState, type DeepState } from "../oracles/nc-offline-doze.js";

/** Writes the raw request under the repo's .cache (never under artifacts) and pushes it to the device once. */
export async function pushRawGetRequest(repoRoot: string, hostHeader: string, path: string): Promise<void> {
  const dir = join(repoRoot, ".cache");
  mkdirSync(dir, { recursive: true });
  const local = join(dir, "lane1-status-req.txt");
  writeFileSync(local, rawGetRequest(hostHeader, path), "utf8");
  await adb(["push", local, DEVICE_REQUEST_PATH]);
}

/** One raw GET from the emulator to the server, parsed. The output is parsed, never hidden. */
export async function rawGetFromEmulator(): Promise<RawGetResult> {
  return parseRawGet(await shell(rawGetShellCommand()));
}

export async function setAirplaneMode(on: boolean): Promise<void> {
  await shell(on ? AIRPLANE_CUT.enable : AIRPLANE_CUT.disable);
}

export async function airplaneModeOn(): Promise<boolean> {
  return isAirplaneOn(await shell(AIRPLANE_CUT.state));
}

export async function deepState(): Promise<DeepState> {
  return parseDeepState(await shell(DEEP_IDLE.state));
}

/** Enables deep idle, forces it, returns the output of the force command and the state read during the window. */
export async function enterForcedDeepIdle(): Promise<{ forceOutput: string; during: DeepState }> {
  await shell(DEEP_IDLE.enable);
  const forceOutput = await shell(DEEP_IDLE.forceIdle);
  const during = await deepState();
  return { forceOutput, during };
}

/** Leaves deep idle: unforce, disable deep. Returns the state read after (must be ACTIVE for the restore proof). */
export async function leaveForcedDeepIdle(): Promise<DeepState> {
  await shell(DEEP_IDLE.unforce);
  await shell(DEEP_IDLE.disableDeep);
  return deepState();
}

/** The device's logcat buffer as text. Read only; the caller filters it. */
export async function readLogcat(): Promise<string> {
  return (await adb(["logcat", "-d", "-v", "time"])).toString("utf8");
}
