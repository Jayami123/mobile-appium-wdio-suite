/**
 * Lane 1 (nc-offline-sync) fault proxy for the HTTP 503 and 500 cases. A streaming reverse proxy on the runner: the
 * emulator reaches it at 10.0.2.2:<port>, it forwards to the harness Nextcloud on 127.0.0.1:8080, and on demand it
 * answers 503 or 500 instead of forwarding. Its control endpoint listens on loopback only.
 *
 * It does not change the harness, the fork or the APK. The injection decision and the policy parser are pure and
 * unit-tested; the forwarder is exercised by the lane spec on the emulator.
 */
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

export type FaultStatus = 500 | 503;
export type FaultMatch = "any" | "put" | "chunk-put";

export interface FaultPolicy {
  readonly mode: "pass" | "fault";
  readonly status: FaultStatus;
  readonly match: FaultMatch;
  /** How many matching requests get the fault. Zero means pass-through. */
  readonly remaining: number;
}

export const PASS_THROUGH: FaultPolicy = { mode: "pass", status: 503, match: "any", remaining: 0 };

/**
 * A chunk upload is a PUT under /remote.php/dav/uploads/<user>/<transfer>/<chunk>. The match is decided on the method and
 * the path only; the body is never read to decide.
 */
export function isChunkPut(method: string, path: string): boolean {
  return method === "PUT" && /^\/remote\.php\/dav\/uploads\/[^/]+\/[^/]+\/[^/]+$/.test(path);
}

export function matchesPolicy(match: FaultMatch, method: string, path: string): boolean {
  if (match === "any") return true;
  if (match === "put") return method === "PUT";
  return isChunkPut(method, path);
}

/** Whether this request gets the fault under the policy. Pure. */
export function shouldInject(policy: FaultPolicy, method: string, path: string): boolean {
  return policy.mode === "fault" && policy.remaining > 0 && matchesPolicy(policy.match, method, path);
}

/** The policy after one request was answered with a fault. Pure. */
export function afterInjection(policy: FaultPolicy): FaultPolicy {
  const remaining = Math.max(0, policy.remaining - 1);
  return { ...policy, remaining, mode: remaining === 0 ? "pass" : policy.mode };
}

/** Parses the control body. Refuses anything outside the allowed values; never echoes the body back. */
export function parsePolicy(raw: unknown): FaultPolicy {
  if (typeof raw !== "object" || raw === null) throw new Error("policy: body must be a JSON object");
  const body = raw as Record<string, unknown>;
  const mode = body["mode"];
  if (mode !== "pass" && mode !== "fault") throw new Error("policy: mode must be pass or fault");
  if (mode === "pass") return PASS_THROUGH;
  const status = body["status"];
  if (status !== 500 && status !== 503) throw new Error("policy: status must be 500 or 503");
  const match = body["match"];
  if (match !== "any" && match !== "put" && match !== "chunk-put") {
    throw new Error("policy: match must be any, put or chunk-put");
  }
  const remaining = body["remaining"];
  if (typeof remaining !== "number" || !Number.isInteger(remaining) || remaining < 1 || remaining > 1000) {
    throw new Error("policy: remaining must be an integer from 1 to 1000");
  }
  return { mode: "fault", status, match, remaining };
}

export interface FaultProxyOptions {
  readonly listenPort: number;
  readonly controlPort: number;
  readonly targetHost: string;
  readonly targetPort: number;
}

export interface FaultProxy {
  readonly servers: readonly Server[];
  policy(): FaultPolicy;
  stop(): Promise<void>;
}

/** Starts the proxy and its loopback control endpoint. The Host header is passed through unchanged. */
export function startFaultProxy(opts: FaultProxyOptions): Promise<FaultProxy> {
  let current: FaultPolicy = PASS_THROUGH;
  let injected = 0;

  const forward = (req: IncomingMessage, res: ServerResponse): void => {
    const method = req.method ?? "GET";
    const path = req.url ?? "/";
    if (shouldInject(current, method, path)) {
      const status = current.status;
      current = afterInjection(current);
      injected += 1;
      req.resume();
      res.writeHead(status, { "Content-Type": "text/plain", "Retry-After": "0" });
      res.end("injected fault");
      return;
    }
    const upstream = httpRequest(
      { host: opts.targetHost, port: opts.targetPort, method, path, headers: req.headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("upstream unreachable");
    });
    req.pipe(upstream);
  };

  const app = createServer(forward);
  const control = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/stats") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ injected, policy: current }));
      return;
    }
    if (req.method !== "POST" || req.url !== "/policy") {
      res.writeHead(404);
      res.end();
      return;
    }
    let text = "";
    req.on("data", (c: Buffer) => {
      text += c.toString("utf8");
      if (text.length > 4096) req.destroy();
    });
    req.on("end", () => {
      try {
        current = parsePolicy(JSON.parse(text));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ policy: current }));
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : "invalid policy" }));
      }
    });
  });

  const listen = (server: Server, port: number, host: string): Promise<void> =>
    new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        resolve();
      });
    });

  return Promise.all([listen(app, opts.listenPort, "127.0.0.1"), listen(control, opts.controlPort, "127.0.0.1")]).then(
    () => ({
      servers: [app, control],
      policy: () => current,
      stop: () =>
        Promise.all(
          [app, control].map(
            (s) =>
              new Promise<void>((resolve) =>
                s.close(() => {
                  resolve();
                }),
              ),
          ),
        ).then(() => undefined),
    }),
  );
}
