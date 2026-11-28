import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The harness keeps the Nextcloud owner and database passwords in its state folder (the same file P4 reads).
 * They are read in-process only. Callers must never print or log them; they are masked before use in CI.
 */
export interface HarnessNextcloudSecrets {
  readonly ownerPassword: string;
  readonly dbPassword: string;
}

export const SECRETS_RELATIVE_PATH = join(
  "node_modules",
  "qa-portfolio-harness",
  ".harness",
  "nextcloud",
  "secrets.json",
);

/** Parses the harness secrets JSON. Throws with the field name only, never a value. */
export function parseHarnessSecrets(text: string): HarnessNextcloudSecrets {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("harness secrets: file is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null) throw new Error("harness secrets: not an object");
  const record = raw as Record<string, unknown>;
  for (const field of ["ownerPassword", "dbPassword"] as const) {
    const value = record[field];
    if (typeof value !== "string" || value.length < 8) {
      throw new Error(`harness secrets: ${field} is missing or too short`);
    }
  }
  return { ownerPassword: record["ownerPassword"] as string, dbPassword: record["dbPassword"] as string };
}

/** Reads the secrets from the repo root. Fails closed when the harness state is absent. */
export function readHarnessSecrets(repoRoot: string): HarnessNextcloudSecrets {
  let text: string;
  try {
    text = readFileSync(join(repoRoot, SECRETS_RELATIVE_PATH), "utf8");
  } catch {
    throw new Error("harness secrets: file not found; run npm run harness:up first");
  }
  return parseHarnessSecrets(text);
}
