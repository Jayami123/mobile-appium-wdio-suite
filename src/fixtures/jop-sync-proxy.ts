import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

/**
 * Lane 4 fault proxy for SYNC-007. Streams to the harness Nextcloud by default and answers 503 or 429 on demand.
 * It listens on 127.0.0.1 only; the emulator reaches it through 10.0.2.2:<port>. The harness is not changed.
 * Probe rounds 4-5 showed that Nextcloud accepts Host 10.0.2.2:<port> through this path (200), so no Host rewrite
 * is needed. The Host header is forwarded unchanged.
 */

export type FaultMode = "pass" | "503" | "429";

export interface ProxyLogLine {
  readonly at: string;
  readonly method: string;
  readonly path: string;
  readonly outcome: string;
}

export class JopSyncFaultProxy {
  private mode: FaultMode = "pass";
  private readonly log: ProxyLogLine[] = [];
  private server: Server | undefined;

  constructor(
    private readonly upstreamPort: number,
    private readonly upstreamHost = "127.0.0.1",
  ) {}

  setMode(mode: FaultMode): void {
    this.mode = mode;
  }

  lines(): readonly ProxyLogLine[] {
    return this.log;
  }

  /** Starts listening. Port 0 picks a free port; the bound port is returned. */
  start(port: number): Promise<number> {
    this.server = createServer((req, res) => {
      this.handle(req, res);
    });
    return new Promise((resolve, reject) => {
      this.server?.once("error", reject);
      this.server?.listen(port, "127.0.0.1", () => {
        const address = this.server?.address();
        if (address === null || address === undefined || typeof address === "string") {
          reject(new Error("proxy: no port"));
        } else resolve(address.port);
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server === undefined) {
        resolve();
        return;
      }
      this.server.close(() => {
        resolve();
      });
    });
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const at = new Date().toISOString();
    const method = req.method ?? "GET";
    const path = req.url ?? "/";
    if (this.mode === "503" || this.mode === "429") {
      const code = this.mode === "503" ? 503 : 429;
      const headers: Record<string, string> = { "Content-Type": "text/plain" };
      if (code === 429) headers["Retry-After"] = "30";
      res.writeHead(code, headers);
      res.end("lane4-injected\n");
      this.log.push({ at, method, path, outcome: `injected ${String(code)}` });
      return;
    }
    const upstream = httpRequest(
      { host: this.upstreamHost, port: this.upstreamPort, path, method, headers: req.headers },
      (ures) => {
        res.writeHead(ures.statusCode ?? 502, ures.headers);
        ures.pipe(res);
        this.log.push({ at, method, path, outcome: `upstream ${String(ures.statusCode ?? 0)}` });
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
      this.log.push({ at, method, path, outcome: "upstream error" });
    });
    req.pipe(upstream);
  }
}
