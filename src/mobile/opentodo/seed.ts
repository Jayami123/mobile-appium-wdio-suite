import { readFileSync } from "node:fs";
import { join } from "node:path";
import { harnessStateDir, readSeed } from "../../fixtures/harness-seed.js";
import type { OpenTodoSmokeSeed } from "../../fixtures/product-seed.js";

/**
 * The three seeded OpenTodo users of the harness contract (.harness/opentodo/seed.json, harness tag v0.6.16,
 * src/adapters/opentodo-seed.ts). Errors name fields, never values. Values go only to the caller, which must never
 * print them.
 */
export type OtRole = "owner" | "memberA" | "memberB";
export const OT_ROLES: readonly OtRole[] = ["owner", "memberA", "memberB"];

export interface OtUser {
  readonly role: OtRole;
  readonly email: string;
  readonly name: string;
  readonly userId: string;
  readonly password: string;
  readonly apiToken: string;
}

export interface OtSeed {
  /** What the runner calls: 127.0.0.1:8082. */
  readonly baseUrl: string;
  /** What the app is told it is served from (OPENTODO_PUBLIC_URL). */
  readonly publicUrl: string;
  readonly users: Readonly<Record<OtRole, OtUser>>;
}

function obj(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`opentodo seed: ${what} is missing or not an object`);
  }
  return value as Record<string, unknown>;
}

function str(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`opentodo seed: ${what} is missing or empty`);
  return value;
}

/** The password is in seed.json for the harness contract; secrets.json is the fallback for an older state folder. */
export function parseOtSeed(seed: unknown, secrets?: unknown): OtSeed {
  const s = obj(seed, "seed.json");
  const users = obj(s["users"], "users");
  const fallback = secrets === undefined ? undefined : obj(obj(secrets, "secrets.json")["users"], "secrets users");
  const out = {} as Record<OtRole, OtUser>;
  for (const role of OT_ROLES) {
    const user = obj(users[role], `users.${role}`);
    const password =
      typeof user["password"] === "string" && user["password"] !== ""
        ? user["password"]
        : str(obj(fallback?.[role], `secrets users.${role}`)["password"], `secrets users.${role}.password`);
    out[role] = {
      role,
      email: str(user["email"], `users.${role}.email`),
      name: str(user["name"], `users.${role}.name`),
      userId: str(user["userId"], `users.${role}.userId`),
      password,
      apiToken: str(user["apiToken"], `users.${role}.apiToken`),
    };
  }
  return { baseUrl: str(s["baseUrl"], "baseUrl"), publicUrl: str(s["publicUrl"], "publicUrl"), users: out };
}

export function readOtSeed(repoRoot: string): OtSeed {
  const seed = readSeed(repoRoot, "opentodo");
  let secrets: unknown;
  try {
    secrets = JSON.parse(readFileSync(join(harnessStateDir(repoRoot, "opentodo"), "secrets.json"), "utf8")) as unknown;
  } catch {
    secrets = undefined;
  }
  return parseOtSeed(seed, secrets);
}

/**
 * The shape the smoke's connectSteps and signInSteps take, filled with one user's fields and the address the app is
 * pointed at (the fault proxy, or the server). The smoke path is reused, not copied (plan decision D6).
 */
export function smokeSeedFor(seed: OtSeed, role: OtRole, baseUrl: string = seed.baseUrl): OpenTodoSmokeSeed {
  const user = seed.users[role];
  return { baseUrl, ownerEmail: user.email, ownerName: user.name, ownerPassword: user.password };
}
