/**
 * Route and status lines of a Vaultwarden log window (the generalised reader; server-log.ts keeps the token-grant check).
 * Line shape seen in run 47571220534: "... POST /identity/connect/token => 200 OK" (F6). The runner's own calls appear in the
 * same log, so callers narrow the window by timestamp and count both sources.
 */
const REQUEST = /\b(GET|POST|PUT|DELETE|PATCH) (\/[^\s]*) => (\d{3})\b/;

export interface RouteLine {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly line: string;
}

export function routeLines(log: string): RouteLine[] {
  const out: RouteLine[] = [];
  for (const line of log.split(/\r?\n/)) {
    const m = REQUEST.exec(line);
    if (m === null) continue;
    out.push({ method: m[1] ?? "", path: m[2] ?? "", status: Number(m[3]), line });
  }
  return out;
}

export interface RouteQuery {
  readonly method: string;
  readonly path: RegExp;
  readonly status?: number;
}

export function findRoute(log: string, query: RouteQuery): RouteLine[] {
  return routeLines(log).filter(
    (r) =>
      r.method === query.method && query.path.test(r.path) && (query.status === undefined || r.status === query.status),
  );
}

/** The client IP of the "logged in successfully" lines, for SESS-003 (is the runner on the same IP as the app). */
export function loginIps(log: string): string[] {
  const out: string[] = [];
  for (const line of log.split(/\r?\n/)) {
    const m = /logged in successfully\. IP: (\S+)/.exec(line);
    if (m !== null && m[1] !== undefined) out.push(m[1]);
  }
  return out;
}
