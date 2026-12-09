import { randomInt } from "node:crypto";

/**
 * Helpers that keep secrets (a device PIN, a passphrase) out of notes, artifacts and logs. Pure, so the rules run without a
 * device. A secret is generated per run, masked before its first use (`::add-mask::` on stdout, which GitHub Actions reads),
 * and every text written from a probe goes through `scrubText`. Commands that would print a secret are run with their output
 * discarded, and success is read from an exit status only.
 */

/** A random 6-digit device PIN (100000 to 999999). The caller masks it before first use. */
export function generatePin(): string {
  return String(randomInt(100_000, 1_000_000));
}

/** The workflow command that masks a value in the job log. Write it to stdout before the value is used. */
export function maskCommand(secret: string): string {
  if (secret.length === 0 || /[\r\n]/.test(secret)) throw new Error("mask: the value is empty or has a line break");
  return `::add-mask::${secret}\n`;
}

/** Shell fragment that runs a command with its output discarded and prints only its exit status. */
export function exitStatusOnly(command: string): string {
  return `${command} >/dev/null 2>&1; echo $?`;
}

/** Replaces every occurrence of each secret (at least 4 characters) with [REDACTED]. Longest secrets first. */
export function scrubText(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of [...secrets].sort((a, b) => b.length - a.length)) {
    if (s.length < 4) continue;
    out = out.split(s).join("[REDACTED]");
  }
  return out;
}

/** Removes the value of every password node from an XML page source, then scrubs the given secrets. */
export function scrubSource(source: string, secrets: readonly string[]): string {
  const noPasswordText = source.replace(
    /(<android\.widget\.EditText[^>]*password="true"[^>]*?)\s+text="[^"]*"/g,
    '$1 text=""',
  );
  return scrubText(noPasswordText, secrets);
}

/** True when a line written to a note or artifact contains one of the secrets (length 4 or more). Used by tests. */
export function leaks(text: string, secrets: readonly string[]): boolean {
  return secrets.some((s) => s.length >= 4 && text.includes(s));
}
