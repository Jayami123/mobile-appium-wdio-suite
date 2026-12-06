/**
 * REST oracle client for the harness OpenTodo server. Every route comes from docs/openapi.json and docs/api.md of
 * OpenTodo v1.11.0 (route tables), cited at each method. The client never logs a header or a body. A response is
 * returned as status plus parsed JSON; callers assert on fields, never print the body.
 */
export interface OtResponse {
  readonly status: number;
  readonly body: unknown;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RestOptions {
  readonly baseUrl: string;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
}

type Auth = { readonly kind: "bearer"; readonly token: string } | { readonly kind: "cookie"; readonly pair: string };

const COOKIE_NAME = "opentodo_session";

/** `opentodo_session=<value>` from the Set-Cookie list of a response, or undefined. Held in memory only. */
export function sessionPairFrom(setCookies: readonly string[]): string | undefined {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${COOKIE_NAME}=`) && pair.length > COOKIE_NAME.length + 1) return pair;
  }
  return undefined;
}

export class OtRest {
  private readonly fetchImpl: Fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: RestOptions) {
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  async request(
    method: string,
    path: string,
    auth?: Auth,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<OtResponse & { setCookies: string[] }> {
    const h: Record<string, string> = { ...(headers ?? {}) };
    // A cookie write without a JSON body and without an Origin is refused with 403 bad_origin (api.md:76, found in run
    // 47572533923: sign-out-everywhere and deactivate answered 403). Such a call sends an empty JSON object.
    const wire = body === undefined && auth?.kind === "cookie" && method !== "GET" ? {} : body;
    if (wire !== undefined) h["content-type"] = "application/json";
    if (auth?.kind === "bearer") h["authorization"] = `Bearer ${auth.token}`;
    if (auth?.kind === "cookie") h["cookie"] = auth.pair;
    const response = await this.fetchImpl(`${this.options.baseUrl}${path}`, {
      method,
      headers: h,
      ...(wire === undefined ? {} : { body: JSON.stringify(wire) }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    let parsed: unknown = undefined;
    if (text !== "") {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = undefined;
      }
    }
    return { status: response.status, body: parsed, setCookies: response.headers.getSetCookie() };
  }

  /** `GET /api/v1/auth/status` (api.md route table). Public; with a cookie it tells whether that session is signed in. */
  async authStatus(cookiePair?: string): Promise<OtResponse> {
    const { status, body } = await this.request(
      "GET",
      "/api/v1/auth/status",
      cookiePair ? { kind: "cookie", pair: cookiePair } : undefined,
    );
    return { status, body };
  }

  /** `GET /api/v1/public/{token}`: no authentication (openapi.json). */
  async publicList(token: string): Promise<OtResponse> {
    const { status, body } = await this.request("GET", `/api/v1/public/${encodeURIComponent(token)}`);
    return { status, body };
  }

  /** Calls as one seeded user with the API token (`Authorization: Bearer`). */
  asToken(apiToken: string): OtTokenClient {
    return new OtTokenClient(this, { kind: "bearer", token: apiToken });
  }

  /** `POST /api/v1/auth/login` `{email, password}`: a cookie session, held inside the returned object. */
  async login(email: string, password: string): Promise<OtSession> {
    const r = await this.request("POST", "/api/v1/auth/login", undefined, { email, password });
    const pair = sessionPairFrom(r.setCookies);
    if (r.status !== 200 || pair === undefined) throw new Error(`login failed: status ${String(r.status)}`);
    return new OtSession(this, pair, password);
  }
}

/** Task, project, membership and public-link calls with one auth. Every method returns status plus body. */
export class OtTokenClient {
  constructor(
    protected readonly rest: OtRest,
    protected readonly auth: Auth,
  ) {}

  protected async call(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<OtResponse> {
    const { status, body: parsed } = await this.rest.request(method, path, this.auth, body, headers);
    return { status, body: parsed };
  }

  /** `GET /api/v1/me` (harness opentodo-seed.ts meRequest). */
  me(): Promise<OtResponse> {
    return this.call("GET", "/api/v1/me");
  }
  /** `GET /api/v1/tasks`: `{tasks:[…]}`, yours and those of projects shared with you (api.md). */
  listTasks(): Promise<OtResponse> {
    return this.call("GET", "/api/v1/tasks");
  }
  /** `POST /api/v1/tasks` with an optional `Idempotency-Key` (api.md "Idempotency keys"). */
  createTask(fields: Record<string, unknown>, idempotencyKey?: string): Promise<OtResponse> {
    return this.call(
      "POST",
      "/api/v1/tasks",
      fields,
      idempotencyKey === undefined ? undefined : { "idempotency-key": idempotencyKey },
    );
  }
  /** `GET /api/v1/tasks/{id}` (openapi.json). A task the caller cannot see answers 404 `not_found` (api.md). */
  getTask(id: string): Promise<OtResponse> {
    return this.call("GET", `/api/v1/tasks/${encodeURIComponent(id)}`);
  }
  /** `GET /api/v1/me/member-invitations`: `{invitations:[{id, kind, targetId, …}]}` (api.md:236). */
  memberInvitations(): Promise<OtResponse> {
    return this.call("GET", "/api/v1/me/member-invitations");
  }
  /** `POST /api/v1/me/member-invitations/{id}/accept`: 200 `{kind, targetId, role}` (api.md:237). */
  acceptInvitation(id: string): Promise<OtResponse> {
    return this.call("POST", `/api/v1/me/member-invitations/${encodeURIComponent(id)}/accept`);
  }
  /** `PATCH /api/v1/tasks/{id}` (openapi.json). */
  updateTask(id: string, fields: Record<string, unknown>): Promise<OtResponse> {
    return this.call("PATCH", `/api/v1/tasks/${encodeURIComponent(id)}`, fields);
  }
  /** `DELETE /api/v1/tasks/{id}`: soft delete to the Trash, 204. */
  deleteTask(id: string): Promise<OtResponse> {
    return this.call("DELETE", `/api/v1/tasks/${encodeURIComponent(id)}`);
  }
  /** `DELETE /api/v1/tasks/{id}/purge`: only an item that is in the Trash, else 409 `not_deleted`. */
  purgeTask(id: string): Promise<OtResponse> {
    return this.call("DELETE", `/api/v1/tasks/${encodeURIComponent(id)}/purge`);
  }
  /** `GET /api/v1/projects`. */
  listProjects(): Promise<OtResponse> {
    return this.call("GET", "/api/v1/projects");
  }
  /** `POST /api/v1/projects` with `name`, `color` (api.md). */
  createProject(fields: Record<string, unknown>): Promise<OtResponse> {
    return this.call("POST", "/api/v1/projects", fields);
  }
  deleteProject(id: string): Promise<OtResponse> {
    return this.call("DELETE", `/api/v1/projects/${encodeURIComponent(id)}`);
  }
  purgeProject(id: string): Promise<OtResponse> {
    return this.call("DELETE", `/api/v1/projects/${encodeURIComponent(id)}/purge`);
  }
  /** `POST /api/v1/projects/{id}/members` `{email, role}`: 201, or 202 `{pending: true}` (api.md). */
  addMember(projectId: string, email: string, role: string): Promise<OtResponse> {
    return this.call("POST", `/api/v1/projects/${encodeURIComponent(projectId)}/members`, { email, role });
  }
  /** `PATCH /api/v1/projects/{id}/members/{userId}` `{role}`. */
  setMemberRole(projectId: string, userId: string, role: string): Promise<OtResponse> {
    return this.call(
      "PATCH",
      `/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
      { role },
    );
  }
  /** `POST /api/v1/projects/{id}/public-links` `{rights, name, layout}`: 201 with the link shown once (openapi.json). */
  createPublicLink(projectId: string, fields: { rights: string; name: string; layout: string }): Promise<OtResponse> {
    return this.call("POST", `/api/v1/projects/${encodeURIComponent(projectId)}/public-links`, fields);
  }
  /** `DELETE /api/v1/projects/{id}/public-links/{linkId}`. */
  revokePublicLink(projectId: string, linkId: string): Promise<OtResponse> {
    return this.call(
      "DELETE",
      `/api/v1/projects/${encodeURIComponent(projectId)}/public-links/${encodeURIComponent(linkId)}`,
    );
  }
  /** `GET /api/v1/projects/{id}/public-links`: active links. */
  listPublicLinks(projectId: string): Promise<OtResponse> {
    return this.call("GET", `/api/v1/projects/${encodeURIComponent(projectId)}/public-links`);
  }
}

/**
 * A cookie session made by the runner (never the device's). The cookie stays inside this object. `cookiePair` exists
 * only so a case can compare behaviour; it is never logged.
 */
export class OtSession extends OtTokenClient {
  private password: string;

  constructor(rest: OtRest, pair: string, password: string) {
    super(rest, { kind: "cookie", pair });
    this.password = password;
  }

  /** `POST /api/v1/auth/reauth` `{password}` (harness opentodo-seed.ts reauthRequest): the "fresh" window for `.recent()` routes. */
  async reauth(): Promise<OtResponse> {
    return this.call("POST", "/api/v1/auth/reauth", { password: this.password });
  }
  /** `POST /api/v1/me/sign-out-everywhere`: 204, ends every session, revokes tokens (api.md:175). Needs a fresh session. */
  signOutEverywhere(): Promise<OtResponse> {
    return this.call("POST", "/api/v1/me/sign-out-everywhere");
  }
  /** `POST /api/v1/me/password` `{currentPassword, newPassword}`: 204, signs out the other sessions. Needs a fresh session. */
  async changePassword(newPassword: string): Promise<OtResponse> {
    const r = await this.call("POST", "/api/v1/me/password", { currentPassword: this.password, newPassword });
    if (r.status === 204) this.password = newPassword;
    return r;
  }
  /** Changes the password from the given current one (used to restore a password after a case). */
  async changePasswordTo(current: string, next: string): Promise<OtResponse> {
    const r = await this.call("POST", "/api/v1/me/password", { currentPassword: current, newPassword: next });
    if (r.status === 204) this.password = next;
    return r;
  }
  /** `POST /api/v1/users/{id}/deactivate`: owner and admins, fresh session; revokes sessions and tokens (openapi.json). */
  deactivateUser(userId: string): Promise<OtResponse> {
    return this.call("POST", `/api/v1/users/${encodeURIComponent(userId)}/deactivate`);
  }
  /** `POST /api/v1/users/{id}/reactivate` (openapi.json). */
  reactivateUser(userId: string): Promise<OtResponse> {
    return this.call("POST", `/api/v1/users/${encodeURIComponent(userId)}/reactivate`);
  }
  /** The session cookie pair, for a replay by the same process. Never log it. */
  get cookiePair(): string {
    return (this.auth as { pair: string }).pair;
  }
}

/** The `error` code of an error body (api.md error table), or "none". It is a code word, never a credential. */
export function errorCode(body: unknown): string {
  if (typeof body !== "object" || body === null) return "none";
  const e = (body as { error?: unknown; code?: unknown }).error;
  if (typeof e === "string") return e;
  if (typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string") {
    return (e as { code: string }).code;
  }
  const c = (body as { code?: unknown }).code;
  return typeof c === "string" ? c : "none";
}

/** Titles of the tasks in a `GET /api/v1/tasks` body. Anything that is not the documented shape gives an empty list. */
export function taskTitles(body: unknown): string[] {
  const tasks = typeof body === "object" && body !== null ? (body as { tasks?: unknown }).tasks : undefined;
  if (!Array.isArray(tasks)) return [];
  return tasks.flatMap((t: unknown) => {
    const title = typeof t === "object" && t !== null ? (t as { title?: unknown }).title : undefined;
    return typeof title === "string" ? [title] : [];
  });
}

/** `{id, title}` pairs of a `GET /api/v1/tasks` body. */
export function taskRefs(body: unknown): { id: string; title: string }[] {
  const tasks = typeof body === "object" && body !== null ? (body as { tasks?: unknown }).tasks : undefined;
  if (!Array.isArray(tasks)) return [];
  return tasks.flatMap((t: unknown) => {
    const r = typeof t === "object" && t !== null ? (t as { id?: unknown; title?: unknown }) : {};
    return typeof r.id === "string" && typeof r.title === "string" ? [{ id: r.id, title: r.title }] : [];
  });
}
