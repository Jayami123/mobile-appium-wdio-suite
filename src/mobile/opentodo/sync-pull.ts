/**
 * Parser for the answer of `POST /api/v1/sync` (docs/sync.md "Exchange", response block: `ops`, `cursor`, `serverTime`,
 * `rejected`). Pure: it reads the fields a lane 3 probe needs and drops the rest. It never returns a session value.
 */

export interface PulledOp {
  readonly id: string;
  readonly entity: string;
  readonly entityId: string;
  readonly field: string;
  readonly value: unknown;
  readonly ts: number;
  readonly device: string;
}

export interface SyncPull {
  readonly ops: readonly PulledOp[];
  readonly cursor: number | undefined;
  readonly serverTime: number | undefined;
  readonly rejected: readonly { readonly id: string; readonly reason: string }[];
}

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Reads an exchange answer. Ops without the fields a probe compares are dropped, not guessed. */
export function parseSyncPull(body: unknown): SyncPull {
  const root = obj(body);
  const rawOps = Array.isArray(root["ops"]) ? (root["ops"] as unknown[]) : [];
  const ops: PulledOp[] = [];
  for (const raw of rawOps) {
    const o = obj(raw);
    const id = str(o["id"]);
    const entity = str(o["entity"]);
    const entityId = str(o["entityId"]);
    const field = str(o["field"]);
    const ts = num(o["ts"]);
    const device = str(o["device"]);
    if (id === undefined || entity === undefined || entityId === undefined || field === undefined) continue;
    if (ts === undefined || device === undefined) continue;
    ops.push({ id, entity, entityId, field, value: o["value"], ts, device });
  }
  const rawRejected = Array.isArray(root["rejected"]) ? (root["rejected"] as unknown[]) : [];
  const rejected = rawRejected.flatMap((raw) => {
    const r = obj(raw);
    const id = str(r["id"]);
    const reason = str(r["reason"]);
    return id === undefined || reason === undefined ? [] : [{ id, reason }];
  });
  return { ops, cursor: num(root["cursor"]), serverTime: num(root["serverTime"]), rejected };
}

/** The ops of one field of one entity, in the order the server gave them, with their stamps. */
export function opsOnField(pull: SyncPull, entityId: string, field: string): readonly PulledOp[] {
  return pull.ops.filter((o) => o.entityId === entityId && o.field === field);
}
