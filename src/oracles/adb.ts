import { execFile } from "node:child_process";

/** Typed adb wrappers for the primitives used by the smoke spec. Only the commands proven in the probe rounds. */

const SAFE_INPUT = /^[A-Za-z0-9_\-.:/@ ]+$/;

/**
 * Escapes text for `adb shell input text`. This is the only allow-list. A space is sent as %s, which is how
 * `input text` reads it; "%" itself is not allowed, so that is unambiguous. Other characters are refused, not guessed.
 */
export function escapeInputText(text: string): string {
  if (!SAFE_INPUT.test(text)) throw new Error("escapeInputText: text contains characters outside the safe set");
  return text.replaceAll(" ", "%s");
}

export function adb(args: readonly string[], timeoutMs = 60_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "adb",
      [...args],
      { encoding: "buffer", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          reject(new Error(`adb ${args[0] ?? ""} failed`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function shell(command: string): Promise<string> {
  return (await adb(["shell", command])).toString("utf8");
}

export async function tap(x: number, y: number): Promise<void> {
  await shell(`input tap ${String(Math.round(x))} ${String(Math.round(y))}`);
}

export async function typeText(text: string): Promise<void> {
  await shell(`input text ${escapeInputText(text)}`);
}

export async function keyEvent(code: number): Promise<void> {
  await shell(`input keyevent ${String(code)}`);
}

export async function clearLogcat(): Promise<void> {
  await adb(["logcat", "-c"]);
}

export async function dumpLogcat(): Promise<Buffer> {
  return adb(["logcat", "-d"]);
}

export async function screenshot(): Promise<Buffer> {
  return adb(["exec-out", "screencap", "-p"]);
}

/**
 * Android keycode(s) for one character of a credential, for `input keyevent`. Letters and digits map to their key;
 * '-' is KEYCODE_MINUS; '_' is Shift + MINUS, sent with `input keycombination`. Anything else is refused, not guessed.
 */
export function keyForChar(ch: string): {
  readonly kind: "keyevent" | "keycombination";
  readonly codes: readonly number[];
} {
  if (/^[a-z]$/.test(ch)) return { kind: "keyevent", codes: [29 + (ch.charCodeAt(0) - 97)] };
  if (/^[0-9]$/.test(ch)) return { kind: "keyevent", codes: [7 + Number(ch)] };
  if (ch === "-") return { kind: "keyevent", codes: [69] };
  if (ch === "_") return { kind: "keycombination", codes: [59, 69] };
  throw new Error("keyForChar: character outside the supported set");
}

/** Sends one character as key events. Uppercase letters are sent as Shift + letter. */
export async function typeByKeys(text: string): Promise<void> {
  for (const ch of text) {
    if (/^[A-Z]$/.test(ch)) {
      await shell(`input keycombination 59 ${String(29 + (ch.charCodeAt(0) - 65))}`);
      continue;
    }
    const key = keyForChar(ch);
    if (key.kind === "keycombination") await shell(`input keycombination ${key.codes.join(" ")}`);
    else await shell(`input keyevent ${key.codes.join(" ")}`);
  }
}

/** The active default input method, as the device reports it. Used for evidence and before typing into a WebView. */
export async function currentImeId(): Promise<string> {
  return (await shell("settings get secure default_input_method")).trim();
}

/** Installed input method ids, as `ime list -s` prints them. */
export async function listImeIds(): Promise<string[]> {
  return (await shell("ime list -s"))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** Switches the default input method to a stock Android keyboard when one is installed. Returns the id it switched to. */
export async function ensureStockKeyboard(): Promise<string | undefined> {
  const current = await currentImeId();
  const installed = await listImeIds();
  const stock = installed.find((id) => /com\.android\.inputmethod\.latin\//.test(id));
  if (stock === undefined) return undefined;
  if (current !== stock) await shell(`ime set ${stock}`);
  return stock;
}
