import { request as httpsRequest } from "node:https";
import { randomUUID } from "node:crypto";
import { loadHarnessCrypto, loadHarnessRequests } from "./vw-crypto.js";

/**
 * Runner-side Vaultwarden REST client: setup and oracle only, never the step under test (the UI is). It logs nothing and its
 * errors name a route and a status, never a header, token, hash or body. Bodies were read from Vaultwarden 1.37.5:
 * CipherData ciphers.rs lines 255 to 318, PasswordOrOtpData (masterPasswordHash) accounts.rs lines 1084 and 1334,
 * EnableAuthenticatorData authenticator.rs lines 51 to 56.
 */

export interface HttpResult {
  readonly status: number;
  readonly text: string;
}

export interface Transport {
  (method: string, path: string, headers: Record<string, string>, body: string | undefined): Promise<HttpResult>;
}

/** node:https with the harness CA (fetch cannot take a CA without a dependency). */
export function httpsTransport(baseUrl: string, ca: Buffer, timeoutMs = 30_000): Transport {
  const base = new URL(baseUrl);
  return (method, path, headers, body) =>
    new Promise((resolve, reject) => {
      const req = httpsRequest(
        {
          hostname: base.hostname,
          port: base.port === "" ? 443 : Number(base.port),
          path,
          method,
          headers: body === undefined ? headers : { ...headers, "content-length": String(Buffer.byteLength(body)) },
          ca,
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => {
            chunks.push(c);
          });
          res.on("end", () => {
            resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") });
          });
        },
      );
      req.on("timeout", () => {
        req.destroy(new Error("timeout"));
      });
      req.on("error", () => {
        reject(new Error(`vaultwarden request failed: ${method} ${path.split("?")[0] ?? path}`));
      });
      if (body !== undefined) req.write(body);
      req.end();
    });
}

export interface VwSession {
  readonly email: string;
  readonly userId: string;
  readonly authHash: string;
  /** The user key, decrypted. Held in memory only. */
  readonly userKey: Buffer;
  readonly accessToken: string;
}

/** Optional parts of a login cipher the lane 3 seeds: a URI, a TOTP seed and custom fields (hidden when `hidden` is true). */
export interface CipherExtras {
  readonly uri?: string;
  readonly totp?: string;
  /** The item's note (the client's `notes` field, encrypted like the others). */
  readonly notes?: string;
  readonly fields?: readonly { readonly name: string; readonly value: string; readonly hidden: boolean }[];
}

export interface CipherSummary {
  readonly id: string;
  readonly name: string;
  readonly revisionDate: string;
  readonly hasCipherKey: boolean;
}

function record(text: string, what: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${what}: the response is not JSON`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${what}: not an object`);
  return parsed as Record<string, unknown>;
}

/** A field by either its camelCase or PascalCase name (Vaultwarden answers with both across routes). */
function field(obj: Record<string, unknown>, name: string): unknown {
  return obj[name] ?? obj[name.charAt(0).toUpperCase() + name.slice(1)];
}

function str(obj: Record<string, unknown>, name: string, what: string): string {
  const value = field(obj, name);
  if (typeof value !== "string" || value === "") throw new Error(`${what}: missing field ${name}`);
  return value;
}

export class VwClient {
  constructor(
    private readonly send: Transport,
    private readonly repoRoot: string = process.cwd(),
  ) {}

  private async call(method: string, path: string, token: string | undefined, json?: unknown): Promise<HttpResult> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (token !== undefined) headers["authorization"] = `Bearer ${token}`;
    let body: string | undefined;
    if (json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(json);
    }
    return this.send(method, path, headers, body);
  }

  /** Password grant. Returns the status too, so a 400 or 429 is a result, not a throw. */
  async tryLogin(
    email: string,
    password: string,
    extra: Record<string, string> = {},
    iterations?: number,
  ): Promise<{ status: number; session?: VwSession; text: string }> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    const requests = await loadHarnessRequests(this.repoRoot);
    // The KDF iteration count is the account's own: after a KDF change the runner must pass the new count (lane 3 SYNC-001).
    const masterKey = crypto.deriveMasterKey(password, email, iterations);
    const authHash = crypto.masterPasswordAuthenticationHash(masterKey, password);
    const req = requests.loginRequest(email, authHash, randomUUID());
    const form = new URLSearchParams(req.body ?? "");
    for (const [k, v] of Object.entries(extra)) form.set(k, v);
    const res = await this.send(req.method, req.path, req.headers, form.toString());
    if (res.status !== 200) return { status: res.status, text: res.text };
    const token = requests.parseLoginToken(res.text);
    const profile = await this.call("GET", "/api/accounts/profile", token);
    if (profile.status !== 200) throw new Error(`vaultwarden profile: status ${String(profile.status)}`);
    const p = record(profile.text, "vaultwarden profile");
    const stretched = crypto.stretchMasterKey(masterKey);
    const userKey = crypto.decryptEncString(str(p, "key", "vaultwarden profile"), stretched);
    return {
      status: 200,
      text: "",
      session: { email, userId: str(p, "id", "vaultwarden profile"), authHash, userKey, accessToken: token },
    };
  }

  async login(email: string, password: string, iterations?: number): Promise<VwSession> {
    const result = await this.tryLogin(email, password, {}, iterations);
    if (result.session === undefined) throw new Error(`vaultwarden login: status ${String(result.status)}`);
    return result.session;
  }

  /** Decrypts one cipher name. A cipher key, when present, is unwrapped with the user key first (F12). Fails closed. */
  async decryptName(session: VwSession, cipher: Record<string, unknown>): Promise<string> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    try {
      const wrapped = field(cipher, "key");
      const key =
        typeof wrapped === "string" && wrapped !== ""
          ? crypto.decryptEncString(wrapped, session.userKey)
          : session.userKey;
      return crypto.decryptEncString(str(cipher, "name", "cipher"), key).toString("utf8");
    } catch {
      throw new Error("ORACLE: cannot decrypt the cipher name (key or MAC mismatch)");
    }
  }

  async listCiphers(session: VwSession): Promise<CipherSummary[]> {
    const res = await this.call("GET", "/api/ciphers", session.accessToken);
    if (res.status !== 200) throw new Error(`vaultwarden list ciphers: status ${String(res.status)}`);
    const data = field(record(res.text, "vaultwarden ciphers"), "data");
    if (!Array.isArray(data)) throw new Error("vaultwarden ciphers: missing field data");
    const out: CipherSummary[] = [];
    for (const item of data as unknown[]) {
      const c = record(JSON.stringify(item), "vaultwarden cipher");
      const key = field(c, "key");
      out.push({
        id: str(c, "id", "vaultwarden cipher"),
        name: await this.decryptName(session, c),
        revisionDate: str(c, "revisionDate", "vaultwarden cipher"),
        hasCipherKey: typeof key === "string" && key !== "",
      });
    }
    return out;
  }

  /** Creates a login cipher with the given plain name, encrypted with the user key. Returns the id. */
  /**
   * Creates a login. `uri`, when given, is stored as the item's one encrypted URI (lane 3 autofill matching). The uri field
   * shape follows the same EncString pattern as the other fields; the server's answer is the check (discovery records it).
   */
  async createLogin(
    session: VwSession,
    name: string,
    username: string,
    password: string,
    extra: CipherExtras = {},
  ): Promise<string> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    const enc = (text: string): string => crypto.encryptEncString(Buffer.from(text, "utf8"), session.userKey);
    const uris = extra.uri === undefined ? [] : [{ uri: enc(extra.uri) }];
    const login: Record<string, unknown> = { username: enc(username), password: enc(password), uris };
    if (extra.totp !== undefined) login["totp"] = enc(extra.totp);
    const body: Record<string, unknown> = {
      type: 1,
      name: enc(name),
      encryptedFor: session.userId,
      login,
    };
    if (extra.notes !== undefined) body["notes"] = enc(extra.notes);
    // The Bitwarden client stores each custom field as { type, name, value, linkedId } with every part encrypted; the
    // type is 1 for a hidden field and 0 for a text field (the same enum as the client's FieldType).
    if (extra.fields !== undefined && extra.fields.length > 0) {
      body["fields"] = extra.fields.map((f) => ({
        type: f.hidden ? 1 : 0,
        name: enc(f.name),
        value: enc(f.value),
        linkedId: null,
      }));
    }
    const res = await this.call("POST", "/api/ciphers", session.accessToken, body);
    if (res.status !== 200) throw new Error(`vaultwarden create cipher: status ${String(res.status)}`);
    return str(record(res.text, "vaultwarden cipher"), "id", "vaultwarden cipher");
  }

  /** Updates a login cipher as the runner (the stale-edit race). Returns the status; the body is never returned. */
  async updateLogin(session: VwSession, id: string, name: string, username: string, password: string): Promise<number> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    const enc = (text: string): string => crypto.encryptEncString(Buffer.from(text, "utf8"), session.userKey);
    const res = await this.call("PUT", `/api/ciphers/${encodeURIComponent(id)}`, session.accessToken, {
      type: 1,
      name: enc(name),
      encryptedFor: session.userId,
      login: { username: enc(username), password: enc(password), uris: [] },
    });
    return res.status;
  }

  /** A cipher as its owner sees it, for the unchanged-on-the-server checks: decrypted name and revision date. */
  async cipherState(session: VwSession, id: string): Promise<{ name: string; revisionDate: string } | undefined> {
    const found = (await this.listCiphers(session)).find((c) => c.id === id);
    return found === undefined ? undefined : { name: found.name, revisionDate: found.revisionDate };
  }

  /** Status only, for the IDOR and race checks. */
  async rawCipher(
    session: VwSession | { accessToken: string },
    method: "GET" | "PUT" | "DELETE",
    id: string,
    json?: unknown,
  ): Promise<HttpResult> {
    return this.call(method, `/api/ciphers/${encodeURIComponent(id)}`, session.accessToken, json);
  }

  /**
   * A raw POST to an account route, for the discovery probes that record the server's answer to a body shape (lane 3
   * SYNC). The caller decides what to do with the status and the text; nothing here interprets them.
   */
  async rawAccountPost(
    session: VwSession | { accessToken: string },
    path: string,
    json?: unknown,
  ): Promise<HttpResult> {
    return this.call("POST", path, session.accessToken, json);
  }

  /** Soft delete (to the trash): PUT /api/ciphers/<id>/delete, ciphers.rs 1590 (sets deleted_at). Status only. */
  async softDeleteCipher(session: VwSession, id: string): Promise<number> {
    return (await this.call("PUT", `/api/ciphers/${encodeURIComponent(id)}/delete`, session.accessToken)).status;
  }

  /** Restore from the trash: PUT /api/ciphers/<id>/restore, ciphers.rs 1680 (clears deleted_at, 2007). Status only. */
  async restoreCipher(session: VwSession, id: string): Promise<number> {
    return (await this.call("PUT", `/api/ciphers/${encodeURIComponent(id)}/restore`, session.accessToken)).status;
  }

  /** The master-password hash for an email and password, as the login and the account routes need it. */
  async masterHash(email: string, password: string, iterations?: number): Promise<string> {
    return this.hash(email, password, iterations);
  }

  async deleteCipher(session: VwSession, id: string): Promise<void> {
    const res = await this.rawCipher(session, "DELETE", id);
    if (res.status !== 200) throw new Error(`CLEANUP FAILED: delete cipher, status ${String(res.status)}`);
  }

  async securityStamp(session: VwSession, password: string): Promise<number> {
    return (
      await this.call("POST", "/api/accounts/security-stamp", session.accessToken, {
        masterPasswordHash: await this.hash(session.email, password),
      })
    ).status;
  }

  async deleteAccount(session: VwSession, password: string, iterations?: number): Promise<void> {
    const res = await this.call("POST", "/api/accounts/delete", session.accessToken, {
      masterPasswordHash: await this.hash(session.email, password, iterations),
    });
    if (res.status !== 200) throw new Error(`CLEANUP FAILED: delete account, status ${String(res.status)}`);
  }

  private async hash(email: string, password: string, iterations?: number): Promise<string> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    return crypto.masterPasswordAuthenticationHash(crypto.deriveMasterKey(password, email, iterations), password);
  }

  /** Runtime user (D6): send-verification-email, then register/finish. The verification token stays in memory. */
  async register(email: string, password: string): Promise<void> {
    const crypto = await loadHarnessCrypto(this.repoRoot);
    const requests = await loadHarnessRequests(this.repoRoot);
    const v = requests.verificationRequest(email);
    const verification = await this.send(v.method, v.path, v.headers, v.body);
    if (verification.status !== 200)
      throw new Error(`vaultwarden register: verification status ${String(verification.status)}`);
    const token = requests.parseVerificationToken(verification.text);
    const keys = crypto.makeRegistrationKeys(password, email);
    const f = requests.registerFinishRequest(
      email,
      token,
      crypto.normaliseEmail(email),
      crypto.DEFAULT_PBKDF2_ITERATIONS,
      keys,
    );
    const done = await this.send(f.method, f.path, f.headers, f.body);
    if (done.status !== 200) throw new Error(`vaultwarden register: finish status ${String(done.status)}`);
  }

  /** TOTP: get-authenticator then authenticator (needs a valid code for the key). Returns the base32 key, in memory only. */
  async authenticatorKey(session: VwSession, password: string): Promise<{ key: string; verificationToken: string }> {
    const res = await this.call("POST", "/api/two-factor/get-authenticator", session.accessToken, {
      masterPasswordHash: await this.hash(session.email, password),
    });
    if (res.status !== 200) throw new Error(`vaultwarden get-authenticator: status ${String(res.status)}`);
    const body = record(res.text, "vaultwarden authenticator");
    const auth = field(body, "authenticator");
    if (typeof auth !== "object" || auth === null)
      throw new Error("vaultwarden authenticator: missing field authenticator");
    return {
      key: str(auth as Record<string, unknown>, "key", "vaultwarden authenticator"),
      verificationToken: str(body, "userVerificationToken", "vaultwarden authenticator"),
    };
  }

  async enableAuthenticator(
    session: VwSession,
    key: string,
    token: string,
    verificationToken: string,
  ): Promise<number> {
    return (
      await this.call("POST", "/api/two-factor/authenticator", session.accessToken, {
        key,
        token,
        userVerificationToken: verificationToken,
      })
    ).status;
  }
}
