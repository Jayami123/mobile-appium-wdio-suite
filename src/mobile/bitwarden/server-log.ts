import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * The server side of the verdict (rule 1 of the Phase 3 ruling): after login, the Vaultwarden log must hold
 * `POST /identity/connect/token => 200` inside the test window. The log is read with read-only `docker logs`; it holds
 * request lines, the email and an address, never the password.
 */

export const TOKEN_GRANT = /POST \/identity\/connect\/token => 200\b/;

/** The lines of the window that show a granted token request. */
export function tokenGrantLines(log: string): string[] {
  return log.split(/\r?\n/).filter((line) => TOKEN_GRANT.test(line));
}

export interface LogSource {
  /** The harness Vaultwarden container name, or undefined when there is none. */
  containerName(): Promise<string | undefined>;
  /** `docker logs --timestamps --since <sinceIso> <name>`, stdout and stderr together. */
  logsSince(name: string, sinceIso: string): Promise<string>;
}

export const DOCKER: LogSource = {
  containerName: async () => {
    const { stdout } = await execFileAsync("docker", [
      "ps",
      "-a",
      "--filter",
      "name=qa-harness-vaultwarden",
      "--format",
      "{{.Names}}",
    ]);
    return stdout
      .split(/\r?\n/)
      .find((name) => name.trim() !== "")
      ?.trim();
  },
  logsSince: async (name, sinceIso) => {
    const { stdout, stderr } = await execFileAsync("docker", ["logs", "--timestamps", "--since", sinceIso, name], {
      maxBuffer: 16 * 1024 * 1024,
    });
    return `${stdout}${stderr}`;
  },
};

export interface ServerCheck {
  readonly ok: boolean;
  /** The whole window of the log, for the artifacts (redacted before upload). */
  readonly window: string;
  readonly grants: readonly string[];
  /** A labelled reason when not ok. */
  readonly error?: string;
}

/** Polls the log until a token grant shows or `timeoutMs` passes. Never throws: a failure is a labelled result. */
export async function checkTokenGrant(
  sinceIso: string,
  source: LogSource = DOCKER,
  timeoutMs = 20_000,
  pollMs = 2_000,
): Promise<ServerCheck> {
  const started = Date.now();
  let window = "";
  let name: string | undefined;
  try {
    name = await source.containerName();
  } catch {
    return {
      ok: false,
      window,
      grants: [],
      error: "SERVER-SIDE: could not list the Vaultwarden container (docker ps failed)",
    };
  }
  if (name === undefined) {
    return { ok: false, window, grants: [], error: "SERVER-SIDE: no harness Vaultwarden container found" };
  }
  for (;;) {
    try {
      window = await source.logsSince(name, sinceIso);
    } catch {
      return { ok: false, window, grants: [], error: "SERVER-SIDE: docker logs failed for the Vaultwarden container" };
    }
    const grants = tokenGrantLines(window);
    if (grants.length > 0) return { ok: true, window, grants };
    if (Date.now() - started >= timeoutMs) {
      return {
        ok: false,
        window,
        grants: [],
        error: `SERVER-SIDE: no "POST /identity/connect/token => 200" in the Vaultwarden log since ${sinceIso}`,
      };
    }
    await sleep(pollMs);
  }
}
