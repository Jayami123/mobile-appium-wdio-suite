import { readFileSync } from "node:fs";
import { join } from "node:path";
import { harnessStateDir, readSeed } from "./harness-seed.js";

/**
 * Typed readers for the Synapse and OpenTodo seed contracts (seed.json plus secrets.json under the harness state
 * folder). Field names were read from the probe runs. Errors name fields, never values; values go only to the caller.
 */

export interface SynapseSmokeSeed {
  readonly aliceUserId: string;
  readonly alicePassword: string;
  readonly caCertPath: string;
  readonly publicHttpsUrl: string;
}

export interface OpenTodoSmokeSeed {
  readonly baseUrl: string;
  readonly ownerEmail: string;
  /** Display name; OpenTodo names the account button in its drawer with it. */
  readonly ownerName: string;
  readonly ownerPassword: string;
}

export interface VaultwardenSmokeSeed {
  /** The https address the emulator uses (tls.publicHttpsUrl, 10.0.2.2). Never the http-style baseUrl. */
  readonly publicHttpsUrl: string;
  readonly email: string;
  /** The only credential of the seed. Never printed, logged or read back. */
  readonly masterPassword: string;
  readonly caCertPath: string;
}

function obj(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new Error(`product seed: ${what} is missing or not an object`);
  return value as Record<string, unknown>;
}

function str(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`product seed: ${what} is missing or empty`);
  return value;
}

export function parseSynapseSeed(seed: unknown, secrets: unknown): SynapseSmokeSeed {
  const s = obj(seed, "synapse seed.json");
  const alice = obj(obj(s["users"], "synapse seed users")["alice"], "synapse seed users.alice");
  const tls = obj(s["tls"], "synapse seed tls (SYNAPSE_TLS must be on)");
  const aliceSecret = obj(
    obj(obj(secrets, "synapse secrets.json")["users"], "synapse secrets users")["alice"],
    "synapse secrets users.alice",
  );
  return {
    aliceUserId: str(alice["userId"], "users.alice.userId"),
    alicePassword: str(aliceSecret["password"], "secrets users.alice.password"),
    caCertPath: str(tls["caCertPath"], "tls.caCertPath"),
    publicHttpsUrl: str(tls["publicHttpsUrl"], "tls.publicHttpsUrl"),
  };
}

export function parseOpenTodoSeed(seed: unknown, secrets: unknown): OpenTodoSmokeSeed {
  const s = obj(seed, "opentodo seed.json");
  const owner = obj(obj(s["users"], "opentodo seed users")["owner"], "opentodo seed users.owner");
  const ownerSecret = obj(
    obj(obj(secrets, "opentodo secrets.json")["users"], "opentodo secrets users")["owner"],
    "opentodo secrets users.owner",
  );
  return {
    baseUrl: str(s["baseUrl"], "baseUrl"),
    ownerEmail: str(owner["email"], "users.owner.email"),
    ownerName: str(owner["name"], "users.owner.name"),
    ownerPassword: str(ownerSecret["password"], "secrets users.owner.password"),
  };
}

/** Field names from the harness v0.6.17 contract (docs/adr/0011-vaultwarden-product.md): all of it is in seed.json. */
export function parseVaultwardenSeed(seed: unknown): VaultwardenSmokeSeed {
  const s = obj(seed, "vaultwarden seed.json");
  const account = obj(s["account"], "vaultwarden seed account");
  const tls = obj(s["tls"], "vaultwarden seed tls");
  return {
    publicHttpsUrl: str(tls["publicHttpsUrl"], "tls.publicHttpsUrl"),
    email: str(account["email"], "account.email"),
    masterPassword: str(account["masterPassword"], "account.masterPassword"),
    caCertPath: str(tls["caCertPath"], "tls.caCertPath"),
  };
}

function readJson(repoRoot: string, product: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(harnessStateDir(repoRoot, product), file), "utf8")) as unknown;
  } catch {
    throw new Error(`product seed: ${product}/${file} not readable; run the harness up step first`);
  }
}

export function readSynapseSeed(repoRoot: string): SynapseSmokeSeed {
  return parseSynapseSeed(readSeed(repoRoot, "synapse"), readJson(repoRoot, "synapse", "secrets.json"));
}

export function readVaultwardenSeed(repoRoot: string): VaultwardenSmokeSeed {
  return parseVaultwardenSeed(readSeed(repoRoot, "vaultwarden"));
}

export function readOpenTodoSeed(repoRoot: string): OpenTodoSmokeSeed {
  return parseOpenTodoSeed(readSeed(repoRoot, "opentodo"), readJson(repoRoot, "opentodo", "secrets.json"));
}

/** The emulator reaches the host as 10.0.2.2; the runner as 127.0.0.1. Only the host part changes. */
export function emulatorUrl(runnerUrl: string): string {
  const u = new URL(runnerUrl);
  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") throw new Error("emulatorUrl: unexpected host");
  return `${u.protocol}//10.0.2.2:${u.port}`;
}
