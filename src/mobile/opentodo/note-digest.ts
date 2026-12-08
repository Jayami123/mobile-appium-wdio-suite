import { createHash } from "node:crypto";

/** A short digest of a REST body, for "the stored note did not change" checks. Pure; the body is never printed. */
export function digestOf(body: unknown): string {
  const text: string = body === undefined ? "" : JSON.stringify(body);
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
