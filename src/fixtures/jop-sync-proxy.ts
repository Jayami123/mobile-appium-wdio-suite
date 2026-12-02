import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

/**
 * Lane 4 fault proxy for SYNC-002 and SYNC-007. It streams to the harness Nextcloud by default and answers 503 or 429 on
 * demand. It can also hold a note upload: once armed, the first PUT of a `.md` item whose body starts with the note's title
 * line is neither forwarded nor answered, so the upload cannot complete until the held request is dropped. A revision item
 * (`type_ 13`) starts with `id:` and never matches. A cut of the emulator's link while that request is held therefore
 * interrupts the note's upload by construction. The proxy listens on 127.0.0.1 only; the emulator reaches it through
 * 10.0.2.2:<port>. The harness is not changed. The Host header is forwarded unchanged (probe round 4).
 */

export type FaultMode = "pass" | "503" | "429";

export interface ProxyLogLine {
  readonly at: string;
  readonly method: string;
  readonly path: string;
  readonly outcome: string;
}

/** True when a `.md` PUT body is the note whose title line is `titleLine` (or any body, when no title line is given). */
export function matchesHold(body: Buffer, titleLine: string | undefined): boolean {
  return titleLine === undefined || body.toString("utf8").startsWith(`${titleLine}\n`);
}

export class JopSyncFaultProxy {
  private mode: FaultMode = "pass";
  private readonly log: ProxyLogLine[] = [];
  private server: Server | undefined;
  private armedHold = false;
  private holdTitleLine: string | undefined;
  private held: { readonly res: ServerResponse; readonly at: string; readonly path: string } | undefined;

  constructor(
    private readonly upstreamPort: number,
    private readonly upstreamHost = "127.0.0.1",
  ) {}

  setMode(mode: FaultMode): void {
    this.mode = mode;
  }

  /**
   * Arms the hold: the next `.md` PUT whose body starts with `titleLine` + newline is held instead of forwarded. Without a
   * title line, the next `.md` PUT is held. Other requests are unaffected.
   */
  armHoldFirstMdPut(titleLine?: string): void {
    this.armedHold = true;
    this.holdTitleLine = titleLine;
  }

  /** True once the armed upload has been held. */
  isHeld(): boolean {
    return this.held !== undefined;
  }

  /** The time the held request arrived, or undefined. */
  heldAt(): string | undefined {
    return this.held?.at;
  }

  /** The path of the held request, or undefined. */
  heldPath(): string | undefined {
    return this.held?.path;
  }

  /** Ends the held request without a response (no 2xx is ever sent for it). Safe to call when nothing is held. */
  dropHeld(): void {
    if (this.held === undefined) return;
    const { res, path, at } = this.held;
    this.held = undefined;
    res.destroy();
    this.log.push({ at, method: "PUT", path, outcome: "held then dropped (no response)" });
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
    this.dropHeld();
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
    if (this.armedHold && method === "PUT" && /\.md$/.test(path)) {
      // Buffer the body so the match can read it. Non-matching uploads are forwarded with the same bytes.
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        chunks.push(c);
      });
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        if (this.armedHold && matchesHold(body, this.holdTitleLine)) {
          this.armedHold = false;
          this.held = { res, at, path };
          this.log.push({
            at,
            method,
            path,
            outcome: `held (no forward, no response; ${String(body.length)} bytes)`,
          });
          return;
        }
        this.forward(req, res, at, method, path, body);
      });
      return;
    }
    this.forward(req, res, at, method, path, undefined);
  }

  private forward(
    req: IncomingMessage,
    res: ServerResponse,
    at: string,
    method: string,
    path: string,
    body: Buffer | undefined,
  ): void {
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
    if (body === undefined) {
      req.pipe(upstream);
    } else {
      upstream.end(body);
    }
  }
}
