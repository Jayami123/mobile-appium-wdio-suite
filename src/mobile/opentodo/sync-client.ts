import type { OtRest, OtResponse, OtSession } from "./rest.js";
import { parseSyncPull, type SyncPull } from "./sync-pull.js";
import { buildSyncBody, type SyncOp } from "./sync-ops.js";

/**
 * The runner's sync exchange (device B) for the lane 3 cases. The cookie stays inside the session object and is never logged.
 * `POST /api/v1/sync` as documented in docs/sync.md ("Exchange"). Pure wiring over the REST client; no device.
 */

/** Posts a batch as the runner's device and returns the raw answer. */
export async function postSync(
  rest: OtRest,
  session: OtSession,
  device: string,
  cursor: number,
  ops: readonly SyncOp[],
): Promise<OtResponse> {
  const r = await rest.request(
    "POST",
    "/api/v1/sync",
    { kind: "cookie", pair: session.cookiePair },
    buildSyncBody(device, cursor, ops),
  );
  return { status: r.status, body: r.body };
}

/** An empty exchange from cursor 0: every op of every other device, with `ts` and `device`. */
export async function pullAll(rest: OtRest, session: OtSession, device: string): Promise<SyncPull> {
  return parseSyncPull((await postSync(rest, session, device, 0, [])).body);
}

/** The id of a task from a create or get answer. */
export function idOf(body: unknown): string | undefined {
  const id = typeof body === "object" && body !== null ? (body as { id?: unknown }).id : undefined;
  return typeof id === "string" ? id : undefined;
}
