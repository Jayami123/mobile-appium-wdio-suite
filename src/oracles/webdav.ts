import { randomBytes } from "node:crypto";
import { sha256Hex } from "../apks/verify.js";

/** Pure helpers and thin fetch wrappers for the Nextcloud WebDAV oracle. Never logs credentials or bodies. */

export const SMOKE_FOLDER_PREFIX = "lane0-smoke-";
const SMOKE_FOLDER_PATTERN = /^lane0-smoke-[a-z0-9]{8,40}$/;

/** Nextcloud owner account used by the harness. */
export const OWNER_USER = "qa-owner";

export function basicAuthorization(user: string, password: string): string {
  if (user === "" || password === "") throw new Error("basicAuthorization: user and password are required");
  return `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;
}

/** A fresh, isolated smoke folder name. Lowercase letters and digits only, so it is safe in a URL and a SQL literal. */
export function newSmokeFolderName(random: (n: number) => Buffer = randomBytes): string {
  return `${SMOKE_FOLDER_PREFIX}${random(6).toString("hex")}`;
}

export function isSmokeFolderName(name: string): boolean {
  return SMOKE_FOLDER_PATTERN.test(name);
}

/** Joins a WebDAV base and a relative path, encoding each segment. Refuses path traversal. */
export function davUrl(base: string, relativePath: string): string {
  const segments = relativePath.split("/").filter((s) => s !== "");
  if (segments.some((s) => s === "." || s === "..")) throw new Error("davUrl: path traversal is not allowed");
  return `${base.replace(/\/+$/, "")}/${segments.map(encodeURIComponent).join("/")}`;
}

/** Nextcloud's files root for the owner, on a given origin. */
export function ownerFilesBase(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/remote.php/dav/files/${OWNER_USER}`;
}

export function assertSmokeFolder(name: string): void {
  if (!isSmokeFolderName(name)) throw new Error("assertSmokeFolder: not an isolated smoke folder name");
}

export interface DavResult {
  readonly status: number;
  readonly body: Uint8Array;
}

async function send(url: string, method: string, authorization: string, body?: Uint8Array): Promise<DavResult> {
  const init: RequestInit = { method, headers: { Authorization: authorization } };
  if (body !== undefined) init.body = Buffer.from(body);
  const response = await fetch(url, init);
  return { status: response.status, body: new Uint8Array(await response.arrayBuffer()) };
}

export function mkcol(url: string, authorization: string): Promise<DavResult> {
  return send(url, "MKCOL", authorization);
}

export function put(url: string, authorization: string, body: Uint8Array): Promise<DavResult> {
  return send(url, "PUT", authorization, body);
}

export function get(url: string, authorization: string): Promise<DavResult> {
  return send(url, "GET", authorization);
}

export function remove(url: string, authorization: string): Promise<DavResult> {
  return send(url, "DELETE", authorization);
}

export function propfindDepth1(url: string, authorization: string): Promise<DavResult> {
  return fetch(url, { method: "PROPFIND", headers: { Authorization: authorization, Depth: "1" } }).then(async (r) => ({
    status: r.status,
    body: new Uint8Array(await r.arrayBuffer()),
  }));
}

export { sha256Hex };
