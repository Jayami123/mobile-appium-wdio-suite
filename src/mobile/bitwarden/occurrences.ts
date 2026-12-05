import type { NamedSecret } from "../../oracles/secret-scan.js";

/** How many times `value` occurs in `bytes`. Counting only: the value is never returned or printed. */
export function countOccurrences(bytes: Uint8Array, value: string): number {
  if (value === "") return 0;
  const haystack = Buffer.from(bytes);
  const needle = Buffer.from(value, "utf8");
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1;
  return count;
}

export interface FileCount {
  readonly file: string;
  readonly name: string;
  readonly count: number;
}

/** Per file and secret name, the files that hold at least one occurrence. Names and counts only (gate G4). */
export function countSecrets(
  files: readonly { file: string; bytes: Uint8Array }[],
  secrets: readonly NamedSecret[],
): FileCount[] {
  const out: FileCount[] = [];
  for (const { file, bytes } of files) {
    for (const secret of secrets) {
      const count = countOccurrences(bytes, secret.value);
      if (count > 0) out.push({ file, name: secret.name, count });
    }
  }
  return out;
}
