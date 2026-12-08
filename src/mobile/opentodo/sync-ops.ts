/**
 * Builder for the operations the runner sends as the "second device" (device B) to `POST /api/v1/sync`. The op shape and the
 * rules come from docs/sync.md of OpenTodo v1.11.0: the op fields at lines 12-30 (`ts` and `device` at line 30), the
 * device-id rules at "Device ids" (the reserved prefixes), the exchange body at lines 386-392, and the clock rules at
 * lines 373-384. The builder checks what the server would refuse, so a bad probe fails here and not as a silent 400.
 * Pure: no network and no device.
 */

export const RESERVED_DEVICE_PREFIXES = [
  "server",
  "agent:",
  "caldav:",
  "issues:",
  "rule:",
  "calsync:",
  "public:",
  "page:",
] as const;

/** Lines 386-392 of docs/sync.md name `clock_skew`; the runner sends the feature so a refusal can be read. */
export const DEFAULT_FEATURES = ["clock_skew", "invalid_ops"] as const;

/** `entityId`: 1 to 64 characters from ASCII letters, digits and `. _ : @ + = ~ -` (docs/sync.md, "Operation"). */
const ENTITY_ID = /^[A-Za-z0-9._:@+=~-]{1,64}$/;

export interface SyncOp {
  readonly id: string;
  readonly entity: "task" | "note" | "reminder";
  readonly entityId: string;
  readonly field: string;
  readonly value: unknown;
  /** Hybrid logical clock, unix ms. Chosen by the runner. */
  readonly ts: number;
  readonly device: string;
}

export interface SyncBody {
  readonly device: string;
  readonly cursor: number;
  readonly ops: readonly SyncOp[];
  readonly features: readonly string[];
}

/** A device id the server accepts: 1 to 64 bytes, not one of the reserved server or agent prefixes. */
export function checkDeviceId(device: string): string {
  if (device.length === 0) throw new Error("sync: device id is empty");
  if (Buffer.byteLength(device, "utf8") > 64) throw new Error("sync: device id is longer than 64 bytes");
  for (const prefix of RESERVED_DEVICE_PREFIXES) {
    // `server` is reserved as the bare id or `server:<boot id>`, never as a prefix of an ordinary id such as serverless.
    const reserved =
      prefix === "server" ? device === "server" || device.startsWith("server:") : device.startsWith(prefix);
    if (reserved) {
      throw new Error(`sync: device id uses the reserved prefix ${prefix}`);
    }
  }
  return device;
}

/** A device id for a runner device: a run-unique label plus a random suffix. Never a reserved prefix. */
export function runnerDeviceId(runId: string, label: string, random: string): string {
  const safe = `${runId}-${label}`.toLowerCase().replace(/[^a-z0-9-]/g, "");
  return checkDeviceId(`p3ot-dev-${safe}-${random}`.slice(0, 64));
}

/** One op. Every field the server checks is checked here: the entity id alphabet, a positive integer `ts`, the device id. */
export function buildOp(input: {
  id: string;
  entity: "task" | "note" | "reminder";
  entityId: string;
  field: string;
  value: unknown;
  ts: number;
  device: string;
}): SyncOp {
  if (!ENTITY_ID.test(input.entityId)) throw new Error("sync: entityId outside the server alphabet");
  if (!Number.isSafeInteger(input.ts) || input.ts <= 0)
    throw new Error("sync: ts must be a positive integer (unix ms)");
  if (input.field.length === 0) throw new Error("sync: field is empty");
  return {
    id: input.id,
    entity: input.entity,
    entityId: input.entityId,
    field: input.field,
    value: input.value,
    ts: input.ts,
    device: checkDeviceId(input.device),
  };
}

/** The exchange body for one batch. `cursor` is the last cursor the runner read (0 for a first pull). */
export function buildSyncBody(device: string, cursor: number, ops: readonly SyncOp[]): SyncBody {
  return {
    device: checkDeviceId(device),
    cursor,
    ops,
    features: [...DEFAULT_FEATURES],
  };
}

/**
 * The runner's clock for device B: a wall time chosen by the probe, moved past every stamp the runner has already sent so
 * its own ops keep increasing (the same rule as docs/sync.md lines 375 and 381: `max(now + offset, last + 1)`).
 */
export function nextStamp(wallMs: number, lastSent: number): number {
  return Math.max(wallMs, lastSent + 1);
}
