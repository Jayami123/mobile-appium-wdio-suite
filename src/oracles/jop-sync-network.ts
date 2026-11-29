/**
 * Lane 4 network and power primitives: command builders and output parsers for the emulator. Pure functions; the
 * spec runs the commands through adb. Every builder here was exercised in Lane 4 probe rounds 1-5 (run ids in
 * docs/evidence/lane4-jop-offline-sync-conflicts.md).
 */

/** Airplane mode through the connectivity service. svc wifi and svc data do NOT cut the emulator path (round 1). */
export function airplaneCommand(on: boolean): string {
  return `cmd connectivity airplane-mode ${on ? "enable" : "disable"}`;
}

/**
 * Raw HTTP GET from the emulator to the runner's Nextcloud through 10.0.2.2. The output is printed in full, so an
 * empty answer is visible (Lane 4 round 1 trap). Returns the shell command for `adb shell`.
 */
export function guestStatusCommand(port: number): string {
  return `printf 'GET /status.php HTTP/1.0\\r\\nHost: 10.0.2.2:${String(port)}\\r\\n\\r\\n' | nc -w 8 10.0.2.2 ${String(port)}; echo EXIT=$?`;
}

export interface GuestStatus {
  readonly reachable: boolean;
  readonly httpStatus: number | null;
}

/** Parses guestStatusCommand output. reachable requires EXIT=0 and an HTTP status line. */
export function parseGuestStatus(output: string): GuestStatus {
  const exit = /EXIT=(\d+)/.exec(output);
  const status = /HTTP\/[0-9.]+ (\d{3})/.exec(output);
  const httpStatus = status === null ? null : Number(status[1]);
  return { reachable: exit?.[1] === "0" && httpStatus !== null, httpStatus };
}

/** Host-side throttle profile for the emulator console (adb emu network speed). Used by SYNC-003 only. */
export function speedCommand(profile: "gsm" | "full"): readonly string[] {
  return ["emu", "network", "speed", profile];
}

/** Doze primitives, in the order proven in round 1 (deep first: `enable deep` must precede `force-idle`). */
export const DOZE_ENABLE_DEEP = "dumpsys deviceidle enable deep";
export const DOZE_FORCE_IDLE = "cmd deviceidle force-idle";
export const DOZE_GET_DEEP = "dumpsys deviceidle get deep";
export const DOZE_UNFORCE = "cmd deviceidle unforce";

/** Parses `dumpsys deviceidle get deep` output: IDLE or ACTIVE (anything else is refused, not guessed). */
export function parseDeepState(output: string): "IDLE" | "ACTIVE" {
  const v = output.trim().split(/\s+/).pop() ?? "";
  if (v === "IDLE" || v === "ACTIVE") return v;
  throw new Error(`parseDeepState: unexpected output`);
}

/** The app-standby bucket line from `am get-standby-bucket`, or refuse. */
export function parseStandbyBucket(output: string): number {
  const n = Number(output.trim());
  if (!Number.isInteger(n) || n < 0) throw new Error("parseStandbyBucket: not a bucket number");
  return n;
}
