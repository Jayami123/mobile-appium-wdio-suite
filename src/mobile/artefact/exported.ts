/**
 * Builders for the hostile-intent driving of P3-AF-MASVS-001 (D14). The component names come from the frozen allowlist, never from here. Only
 * `am start -n <component>` is built: no broadcast to a non-exported receiver ever. Extras: none (null), oversized, mistyped.
 */
const SAFE_COMPONENT = /^[a-z][a-z0-9_.]*\/[A-Za-z0-9_.$]+$/;
const SAFE_KEY = /^[A-Za-z0-9_.]+$/;

export interface HostileIntent {
  readonly label: string;
  readonly command: string;
}

const component = (pkg: string, cls: string): string => {
  const full = `${pkg}/${cls}`;
  if (!SAFE_COMPONENT.test(full)) throw new Error("exported: component outside the safe set");
  return full;
};

/** `am start -n` with no extras at all (the "null" case). */
export const plainStart = (pkg: string, cls: string, action?: string): HostileIntent => ({
  label: "no extras",
  command: `am start -W -n ${component(pkg, cls)}${action === undefined ? "" : ` -a ${action}`}`,
});

/** A string extra of `bytes` characters (a, repeated). The shell command line, not the component, limits the size; an `am` failure above the limit is the sender's. */
export function oversizedStart(pkg: string, cls: string, key: string, bytes: number, action?: string): HostileIntent {
  if (!SAFE_KEY.test(key)) throw new Error("exported: bad extra key");
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > 512 * 1024)
    throw new Error("exported: oversized extra out of range (1 byte to 512 KiB)");
  return {
    label: `string extra of ${String(bytes)} bytes`,
    command: `am start -W -n ${component(pkg, cls)}${action === undefined ? "" : ` -a ${action}`} --es ${key} ${"a".repeat(bytes)}`,
  };
}

/** An extra of the wrong type for a key the app may read as another: an int or a bad string where a Uri or a string is read. */
export function mistypedStarts(pkg: string, cls: string, key: string, action?: string): HostileIntent[] {
  if (!SAFE_KEY.test(key)) throw new Error("exported: bad extra key");
  const base = `am start -W -n ${component(pkg, cls)}${action === undefined ? "" : ` -a ${action}`}`;
  return [
    { label: `int extra for ${key}`, command: `${base} --ei ${key} 5` },
    { label: `string extra for ${key}`, command: `${base} --es ${key} not_a_uri` },
    { label: `boolean extra for ${key}`, command: `${base} --ez ${key} true` },
    { label: `string array extra for ${key}`, command: `${base} --esa ${key} a,b` },
  ];
}

/** What `am start` printed: a refusal the sender sees (the component did not start) is not an app failure. */
export function startOutcome(output: string): "started" | "refused" | "sender-failure" {
  if (/Error type 3|Error: Activity class .* does not exist|Permission Denial|SecurityException/i.test(output))
    return "refused";
  if (/Argument list too long|Broken pipe|command too long|FAILED|Exception occurred/i.test(output))
    return "sender-failure";
  return /Status: ok|Starting:|Complete/.test(output) ? "started" : "sender-failure";
}

/**
 * An oversized string extra read from a file on the device: `am start ... --es key "$(cat <file>)"`. Lane 2 discovery (run 47637318033) showed a 64 KiB
 * argument fail in `adb shell` and a 400 KiB one fail on the host (`spawn E2BIG`), both on the sender's side. A device file keeps the host argv short, and the
 * shell's own limit (one argument at most 128 KiB) is the sender's limit then; the case sizes it under that and records an `am` failure as the sender's.
 */
export function oversizedFromFile(
  pkg: string,
  cls: string,
  key: string,
  file: string,
  bytes: number,
  action?: string,
): HostileIntent {
  if (!SAFE_KEY.test(key)) throw new Error("exported: bad extra key");
  if (!/^\/data\/local\/tmp\/p3af-[A-Za-z0-9._-]+$/.test(file))
    throw new Error("exported: the extra file must be a p3af- file in /data/local/tmp");
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > 120_000)
    throw new Error("exported: file-based extra out of range (1 byte to 120,000 bytes)");
  return {
    label: `string extra of ${String(bytes)} bytes from a file`,
    command: `sh -c 'am start -W -n ${component(pkg, cls)}${action === undefined ? "" : ` -a ${action}`} --es ${key} "$(cat ${file})"'`,
  };
}
