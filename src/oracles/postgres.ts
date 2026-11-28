import { createPgClient } from "qa-portfolio-harness";

type Pool = ReturnType<typeof createPgClient>;

/**
 * Read-only Postgres oracle on the harness database (127.0.0.1:5460). The password comes from the harness secrets file,
 * is read in-process, and is never printed. The harness pool already sets default_transaction_read_only.
 */
export const HARNESS_DB_PORT = 5460;
export const HARNESS_DB_USER = "nextcloud";
export const HARNESS_DB_NAME = "nextcloud";

export function harnessDbUrl(password: string): string {
  if (password === "") throw new Error("harnessDbUrl: password is required");
  return `postgres://${HARNESS_DB_USER}:${encodeURIComponent(password)}@127.0.0.1:${String(HARNESS_DB_PORT)}/${HARNESS_DB_NAME}`;
}

export function openReadOnlyPool(password: string): Pool {
  return createPgClient(harnessDbUrl(password));
}

/** Count of Nextcloud filecache rows at an exact path such as "files/<folder>/<name>". */
export async function filecacheRowCount(pool: Pool, path: string): Promise<number> {
  const result = await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM oc_filecache WHERE path = $1", [path]);
  const row = result.rows[0];
  if (row === undefined) throw new Error("filecacheRowCount: no row returned");
  return row.n;
}
