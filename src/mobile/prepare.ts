import { readSynapseSeed, readVaultwardenSeed } from "../fixtures/product-seed.js";
import { disableImeContactsPrompt, enableAdbRoot, installUserCa } from "./device.js";
import type { Lane } from "./lane.js";

export interface PrepareDeps {
  disableImePrompt(log: (line: string) => void): Promise<void>;
  /** The harness CA of the lane's own product (Synapse for Element X, Vaultwarden for Bitwarden). */
  caCertPath(lane: Lane): string;
  installCa(caCertPath: string, log: (line: string) => void): Promise<void>;
  /** Root shell for the thread stacks of a hung app (`debuggerd -j` needs it). */
  ensureRoot(log: (line: string) => void): Promise<void>;
}

const DEVICE: PrepareDeps = {
  disableImePrompt: disableImeContactsPrompt,
  caCertPath: (lane) =>
    lane === "bitwarden" ? readVaultwardenSeed(process.cwd()).caCertPath : readSynapseSeed(process.cwd()).caCertPath,
  installCa: installUserCa,
  ensureRoot: enableAdbRoot,
};

/**
 * Device state that must exist before any Appium session. Installing the CA runs `adb root`, which restarts adbd and
 * kills a running UiAutomator2 server (run 47488304327, artifact p3-discovery-ex-47488304327, appium-server.log).
 * Call this only from the launcher's `onPrepare` in wdio.conf.ts; prepare.test.ts holds that line.
 */
export async function prepareDevice(
  lane: Lane,
  log: (line: string) => void,
  deps: PrepareDeps = DEVICE,
): Promise<void> {
  await deps.disableImePrompt(log);
  if (lane === "elementx" || lane === "bitwarden") await deps.installCa(deps.caCertPath(lane), log);
  if (lane === "artefact") await deps.ensureRoot(log);
}
