import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Socket } from "node:net";

/**
 * A small fault-injecting HTTP forwarder between the emulator and the harness OpenTodo server (plan decision D5). The
 * app is pointed at http://10.0.2.2:<port>; the proxy forwards to the server on the runner. Headers and bodies are
 * forwarded untouched (the Origin header is never rewritten). Modes: pass, block, hold, forge a response for one route.
 *
 * The log holds method, path without query, status and timing only: no header, no body, no query. Path segments that
 * look like a token are masked, so a public-link token or an invitation secret never reaches the log.
 */
export const OT_PROXY_PORT = 18082;

export type ProxyMode = "pass" | "block" | "hold";

export interface ProxyEntry {
  readonly method: string;
  /** Path only, token-like segments replaced by `:tok`. */
  readonly path: string;
  readonly hasQuery: boolean;
  /** The status sent to the app, or `reset` / `held` when the socket was cut or the request is still held. */
  readonly status: number | "reset" | "held";
  readonly ms: number;
  /** pass, block, hold or forge: what the proxy did. */
  readonly action: "pass" | "block" | "hold" | "forge";
  readonly at: number;
}

export interface ForgedRoute {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly body: string;
}

/** Rewrites fields of one route's JSON answer; the rest of the real answer is kept. */
export interface PatchedRoute {
  readonly method: string;
  readonly path: string;
  readonly set: Readonly<Record<string, unknown>>;
}

export interface ProxyOptions {
  readonly target: URL;
  readonly port?: number;
  readonly host?: string;
  /** How a held request ends if nobody releases it. Default 60 s: the socket is reset. */
  readonly holdLimitMs?: number;
}

const TOKEN_LIKE = /^[A-Za-z0-9_-]{20,}$/;

/** Masks path segments that look like a secret (20 or more URL-safe characters). */
export function maskPath(path: string): string {
  return path
    .split("/")
    .map((segment) => (TOKEN_LIKE.test(segment) ? ":tok" : segment))
    .join("/");
}

export class FaultProxy {
  readonly entries: ProxyEntry[] = [];
  private server: Server | undefined;
  private mode: ProxyMode = "pass";
  private forged: ForgedRoute | undefined;
  private patched: PatchedRoute | undefined;
  private readonly held = new Set<{ socket: Socket; release: () => void; entry: number }>();
  private readonly sockets = new Set<Socket>();

  constructor(private readonly options: ProxyOptions) {}

  setMode(mode: ProxyMode): void {
    this.mode = mode;
  }

  getMode(): ProxyMode {
    return this.mode;
  }

  /** Answers one method and path with a fixed status and body, in any mode but block. Pass undefined to clear it. */
  forge(route: ForgedRoute | undefined): void {
    this.forged = route;
  }

  /**
   * Answers one method and path with the server's real JSON answer and the given top-level fields set. The upstream request
   * asks for an uncompressed answer so the body can be read. Pass undefined to clear it.
   */
  patch(route: PatchedRoute | undefined): void {
    this.patched = route;
  }

  /** Forwards every held request to the server now. */
  releaseHeld(): number {
    const all = [...this.held];
    this.held.clear();
    for (const h of all) h.release();
    return all.length;
  }

  /** Cuts the socket of every held request: the app sees a reset connection. */
  resetHeld(): number {
    const all = [...this.held];
    this.held.clear();
    for (const h of all) {
      const e = this.entries[h.entry];
      if (e !== undefined) this.entries[h.entry] = { ...e, status: "reset", ms: Date.now() - e.at };
      h.socket.destroy();
    }
    return all.length;
  }

  heldCount(): number {
    return this.held.size;
  }

  /** Requests logged since `from` (an index into entries) whose path starts with the prefix. */
  count(pathPrefix: string, from = 0): number {
    return this.entries.slice(from).filter((e) => e.path.startsWith(pathPrefix)).length;
  }

  async start(): Promise<number> {
    const server = createServer((req, res) => {
      this.handle(req, res);
    });
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.options.port ?? 0, this.options.host ?? "127.0.0.1", () => {
        resolve();
      });
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("fault proxy: no port");
    return address.port;
  }

  async stop(): Promise<void> {
    this.resetHeld();
    for (const s of this.sockets) s.destroy();
    const server = this.server;
    this.server = undefined;
    if (server === undefined) return;
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }

  private log(
    req: IncomingMessage,
    status: ProxyEntry["status"],
    action: ProxyEntry["action"],
    started: number,
  ): number {
    const url = new URL(req.url ?? "/", "http://proxy");
    this.entries.push({
      method: req.method ?? "GET",
      path: maskPath(url.pathname),
      hasQuery: url.search !== "",
      status,
      ms: Date.now() - started,
      action,
      at: started,
    });
    return this.entries.length - 1;
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const started = Date.now();
    const url = new URL(req.url ?? "/", "http://proxy");
    if (this.mode === "block") {
      this.log(req, "reset", "block", started);
      req.socket.destroy();
      return;
    }
    const forged = this.forged;
    if (forged !== undefined && forged.method === req.method && forged.path === url.pathname) {
      req.resume();
      res.writeHead(forged.status, { "content-type": "application/json" });
      res.end(forged.body);
      this.log(req, forged.status, "forge", started);
      return;
    }
    if (this.mode === "hold") {
      req.pause();
      const entry = this.log(req, "held", "hold", started);
      let done = false;
      const release = (): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.forward(req, res, started, "hold", entry);
      };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        this.held.delete(handle);
        const e = this.entries[entry];
        if (e !== undefined) this.entries[entry] = { ...e, status: "reset", ms: Date.now() - e.at };
        req.socket.destroy();
      }, this.options.holdLimitMs ?? 60_000);
      const handle = { socket: req.socket, release, entry };
      this.held.add(handle);
      return;
    }
    const patched = this.patched;
    const patchIt = patched !== undefined && patched.method === req.method && patched.path === url.pathname;
    this.forward(req, res, started, "pass", undefined, patchIt ? patched : undefined);
  }

  private forward(
    req: IncomingMessage,
    res: ServerResponse,
    started: number,
    action: "pass" | "hold",
    entry?: number,
    patch?: PatchedRoute,
  ): void {
    const target = this.options.target;
    const upstream = httpRequest(
      {
        host: target.hostname,
        port: target.port === "" ? 80 : Number(target.port),
        method: req.method,
        path: req.url,
        headers: patch === undefined ? req.headers : { ...req.headers, "accept-encoding": "identity" },
      },
      (reply) => {
        if (patch !== undefined) {
          const chunks: Buffer[] = [];
          reply.on("data", (c: Buffer) => chunks.push(c));
          reply.on("end", () => {
            let body = Buffer.concat(chunks);
            try {
              const parsed = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
              body = Buffer.from(JSON.stringify({ ...parsed, ...patch.set }), "utf8");
            } catch {
              // Not JSON: sent on unchanged.
            }
            const headers = { ...reply.headers, "content-length": String(body.length) };
            delete headers["content-encoding"];
            delete headers["transfer-encoding"];
            res.writeHead(reply.statusCode ?? 502, headers);
            res.end(body);
            const status = reply.statusCode ?? 502;
            if (entry === undefined) this.log(req, status, "forge", started);
          });
          return;
        }
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(res);
        reply.on("end", () => {
          const status = reply.statusCode ?? 502;
          if (entry === undefined) this.log(req, status, action, started);
          else {
            const e = this.entries[entry];
            if (e !== undefined) this.entries[entry] = { ...e, status, ms: Date.now() - e.at };
          }
        });
      },
    );
    upstream.on("error", () => {
      if (entry === undefined) this.log(req, 502, action, started);
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
    req.resume();
  }
}
