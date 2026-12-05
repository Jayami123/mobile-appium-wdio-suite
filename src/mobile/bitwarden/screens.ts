import { permissionDialog, type InterruptHandler } from "../settle.js";

/**
 * Bitwarden Android selectors. None is written yet: nothing has been observed on an emulator. Phase 2 reads the real
 * dumps and fills each constant with its evidence (run id, artifact, dump file) next to it.
 */
export const BW = {} as const;

/** Overlays that can open over the expected screen. Filled from the discovery dumps. */
export const BW_HANDLERS: readonly InterruptHandler[] = [permissionDialog];
