/**
 * Network-cut primitive for the Lane 1 (nc-offline-sync) cases. Airplane mode is the only cut that was proven to cut the
 * emulator's traffic to 10.0.2.2:8080 on every probe run. Evidence: probe runs 46195136387, 46196202935, 46196757442,
 * 46197332805, 46197957240, 46198567559, 46199144167 and 46199668235 (airplane 9 of 9, raw GET fails with
 * "Network is unreachable", restore 3.0 to 3.1 s). svc wifi was refused (GET 200 while disabled, run 46195136387);
 * svc data was refused (route moves eth0 to wlan0 and the GET stays 200, runs 46196757442 and 46196202935).
 *
 * Pure builders and parsers only. Commands run through the adb wrapper in the caller; nothing here touches a device.
 */

export const AIRPLANE_CUT = {
  enable: "cmd connectivity airplane-mode enable",
  disable: "cmd connectivity airplane-mode disable",
  state: "settings get global airplane_mode_on",
} as const;

/** The device-side request file used by the raw GET. Pushed once per job by the caller. */
export const DEVICE_REQUEST_PATH = "/data/local/tmp/lane1-status-req.txt";

/** The raw HTTP/1.0 request the emulator sends to the server (no body, connection closed after the answer). */
export function rawGetRequest(hostHeader: string, path: string): string {
  if (hostHeader.trim() === "") throw new Error("rawGetRequest: a Host header is required");
  if (!path.startsWith("/")) throw new Error("rawGetRequest: the path must start with /");
  return `GET ${path} HTTP/1.0\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`;
}

/** The shell command that sends the request file over toybox nc and prints the exit code after the answer. */
export function rawGetShellCommand(host = "10.0.2.2", port = 8080): string {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("rawGetShellCommand: invalid port");
  return `toybox nc -w 5 ${host} ${String(port)} < ${DEVICE_REQUEST_PATH}; echo rc=$?`;
}

export interface RawGetResult {
  readonly ok: boolean;
  readonly statusLine: string;
}

/**
 * Parses the output of rawGetShellCommand. ok is true only for an HTTP/1.x 200 answer. A failed connection prints
 * "Network is unreachable" and no HTTP line, which is reported as ok false with an empty status line.
 */
export function parseRawGet(output: string): RawGetResult {
  const line = output.split("\n").find((l) => /^HTTP\/1\.[01] /.test(l.trim())) ?? "";
  const statusLine = line.trim();
  return { ok: /^HTTP\/1\.[01] 200\b/.test(statusLine), statusLine };
}

/** Reads `settings get global airplane_mode_on` output: "1" is on, "0" is off. Anything else is an error. */
export function isAirplaneOn(settingsOutput: string): boolean {
  const value = settingsOutput.trim();
  if (value === "1") return true;
  if (value === "0") return false;
  throw new Error(`isAirplaneOn: unexpected airplane_mode_on value (length ${String(value.length)})`);
}

/**
 * The cut is proven only when the answer before the cut is 200, the answer during the cut is not 200, and the answer
 * after the restore is 200 again. Any other sequence is a failed proof and the caller must stop the case.
 */
export function cutIsProven(before: RawGetResult, during: RawGetResult, after: RawGetResult): boolean {
  return before.ok && !during.ok && after.ok;
}
