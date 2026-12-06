import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { type Flows, makeFlows } from "../../src/mobile/bitwarden/flows.js";
import { readCa, readRunnerSeed, type VaultwardenRunnerSeed } from "../../src/mobile/bitwarden/seed.js";
import { sweep, type Store } from "../../src/mobile/bitwarden/sentinel.js";
import { DOCKER } from "../../src/mobile/bitwarden/server-log.js";
import { linesSince } from "../../src/mobile/bitwarden/server-window.js";
import { httpsTransport, VwClient, type VwSession } from "../../src/mobile/bitwarden/vw-api.js";
import { launchFresh } from "../../src/mobile/device.js";
import { readAppIdentity, type AppIdentity } from "../../src/mobile/pins.js";
import { SmokeRun } from "../../src/mobile/smoke-run.js";

/** What every lane 1 spec needs: the run log, the seed, the runner's REST client and the UI flows. */
export interface Env {
  readonly run: SmokeRun;
  readonly seed: VaultwardenRunnerSeed;
  readonly app: AppIdentity;
  readonly client: VwClient;
  readonly flows: Flows;
  readonly runId: string;
  readonly launch: () => Promise<void>;
  /** The runner's session for a user, logged in once. Vaultwarden limits password grants per IP (burst 10, one more per 60 s). */
  readonly session: (email: string, password: string) => Promise<VwSession>;
  /** Drops a cached session (after a security-stamp reset the token is dead). */
  readonly forgetSession: (email: string) => void;
}

export function makeEnv(): Env {
  const run = new SmokeRun("bitwarden");
  const seed = readRunnerSeed(process.cwd());
  const app = readAppIdentity(process.cwd(), "bitwarden");
  const client = new VwClient(httpsTransport(seed.runnerUrl, readCa(seed)));
  const cache = new Map<string, Promise<VwSession>>();
  return {
    run,
    seed,
    app,
    client,
    session: (email, password) => {
      let cached = cache.get(email);
      if (cached === undefined) {
        cached = client.login(email, password);
        cache.set(email, cached);
        cached.catch(() => cache.delete(email));
      }
      return cached;
    },
    forgetSession: (email) => {
      cache.delete(email);
    },
    flows: makeFlows(browser, run, seed),
    runId: process.env["GITHUB_RUN_ID"] ?? "local",
    launch: () => launchFresh(browser, app, run.log),
  };
}

/** The Vaultwarden log since `sinceIso`. An unreadable log is a labelled error: the server-side oracle never passes by default. */
export async function logSince(sinceIso: string): Promise<string> {
  const name = await DOCKER.containerName();
  if (name === undefined) throw new Error("SERVER-SIDE: no harness Vaultwarden container found");
  // docker's --since is not exact to the millisecond: keep only the lines strictly after the start (run 47618099111).
  return linesSince(await DOCKER.logsSince(name, sinceIso), sinceIso);
}

/** The seeded user's ciphers as a cleanup store (decrypted names, run-unique prefix decides what goes). */
export function cipherStore(env: Env, session: VwSession): Store {
  return {
    list: async () => (await env.client.listCiphers(session)).map((c) => ({ id: c.id, name: c.name })),
    remove: (id) => env.client.deleteCipher(session, id),
  };
}

/** Sweeps this run's ciphers of the seeded user under the case's label. Throws a labelled error when a delete fails. */
export async function sweepSeeded(env: Env, caseId: string): Promise<void> {
  const session = await env.session(env.seed.email, env.seed.masterPassword);
  await sweep(cipherStore(env, session), env.runId, caseId);
}

/** Retries a REST read until it holds, within a limit (a document wait on the server, never a screen wait). */
export async function pollUntil<T>(what: string, read: () => Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(`${what}: not seen within ${String(timeoutMs / 1000)} s`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

/** The pinned APK on the runner (fetched by `npm run apks:fetch`, size and SHA-256 checked), for the manifest read. */
export function apkPath(): string {
  const pins = JSON.parse(readFileSync(join(process.cwd(), "apps", "pins.json"), "utf8")) as {
    apps: Record<string, { assetName?: string }>;
  };
  const asset = pins.apps["bitwarden"]?.assetName;
  if (asset === undefined) throw new Error("pins: no bitwarden assetName");
  return join(process.cwd(), ".cache", "apks", asset);
}

/** Login, add one item and lock, ready for the cases that look at a locked app. Returns the sentinels. */
export async function lockedWithItem(env: Env, caseId: string): Promise<{ name: string; user: string; pw: string }> {
  const { flows, seed } = env;
  const name = `p3bw-${env.runId}-${caseId}-name`;
  const user = `p3bw-${env.runId}-${caseId}-user`;
  const pw = `p3bw-${env.runId}-${caseId}-pw`;
  await flows.signIn(seed.email, env.launch);
  await flows.waitVaultList();
  await flows.createLogin(name, user, pw);
  await flows.waitItemListed(name);
  await flows.backToVaultRoot();
  await flows.lockFromOverflow();
  await flows.waitUnlockScreen();
  return { name, user, pw };
}
