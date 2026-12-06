import { shell } from "../../oracles/adb.js";

/** One device shell command. The Artefact helpers take this, so unit tests pass a fake and CI passes `adb shell`. */
export type Sh = (command: string) => Promise<string>;

export const deviceSh: Sh = shell;

/** Names the helpers put inside a single-quoted shell word. Anything else is refused, never escaped. */
const SAFE_WORD = /^[A-Za-z0-9._\-/ ()]+$/;

export function quoted(word: string): string {
  if (!SAFE_WORD.test(word)) throw new Error("sh: a path or name outside the safe set");
  return `'${word}'`;
}
