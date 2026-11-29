/**
 * Upload-state oracle for the Lane 1 (nc-offline-sync) cases. Pure parsers over the app's logcat text, plus the chunk-size
 * rule from the pinned Nextcloud Android library. The fixtures below are the exact lines printed in probe round 10 (run
 * 46228373586) and round 12 (run 46230187883).
 *
 * The app's chunked upload path is taken when the file size is larger than chunkSize(serverMax) (library
 * ChunkedFileUploadRemoteOperation.kt, library tag 2.27.0). Round 10 and round 12 confirmed the sizes from logcat.
 */

export const MIN_CHUNK_SIZE = 10_240_000;
export const DEFAULT_CHUNK_SIZE = 40_960_000;

/** Library rule: a known server maximum sets the chunk size (never below the minimum); unknown uses Wi-Fi or mobile. */
export function chunkSizeFor(onWifi: boolean, serverMaxChunkSize: number): number {
  if (serverMaxChunkSize <= 0) return onWifi ? DEFAULT_CHUNK_SIZE : MIN_CHUNK_SIZE;
  return Math.max(serverMaxChunkSize, MIN_CHUNK_SIZE);
}

/** True when the app takes the chunked path for this file size. */
export function isChunkedUpload(fileSize: number, onWifi: boolean, serverMaxChunkSize: number): boolean {
  return fileSize > chunkSizeFor(onWifi, serverMaxChunkSize);
}

/** The chunk sizes a file of this size is split into (the last chunk takes the remainder). */
export function expectedChunkSizes(fileSize: number, chunkSize: number): number[] {
  if (fileSize <= 0 || chunkSize <= 0) throw new Error("expectedChunkSizes: sizes must be positive");
  const sizes: number[] = [];
  let left = fileSize;
  while (left > 0) {
    const n = Math.min(chunkSize, left);
    sizes.push(n);
    left -= n;
  }
  return sizes;
}

/** The transfer id of the most recent chunked upload for this user, from the MKCOL request line. */
export function transferIdFromLogcat(logcat: string, user: string): string | undefined {
  if (!/^[a-z0-9-]+$/.test(user)) throw new Error("transferIdFromLogcat: user must be a plain account name");
  const re = new RegExp(`REQUEST MKCOL /remote\\.php/dav/uploads/${user}/([0-9a-f]{16,64})`, "g");
  let last: string | undefined;
  for (const m of logcat.matchAll(re)) last = m[1];
  return last;
}

export interface ChunkResult {
  readonly chunkId: number;
  readonly offset: number;
  readonly size: number;
  readonly httpStatus: number;
}

/** Each chunk the app reported: "chunk id: N from OFFSET size: SIZE, HTTP result status CODE". */
export function chunkResultsFromLogcat(logcat: string): ChunkResult[] {
  const re = /chunk id: (\d+) from (\d+) size: (\d+), HTTP result status (\d{3})/g;
  return [...logcat.matchAll(re)].map((m) => ({
    chunkId: Number(m[1]),
    offset: Number(m[2]),
    size: Number(m[3]),
    httpStatus: Number(m[4]),
  }));
}

/** The app reported the upload operation finished with a success status for this file name. */
export function uploadFinishedOk(logcat: string, fileName: string): boolean {
  const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}: Operation finished with HTTP status code 201 \\(success\\)`);
  return re.test(logcat);
}

/** The chunk-by-chunk judgement used by the drop case: every expected chunk reported 201 with its expected size, in order. */
export function chunksCompleteInOrder(results: readonly ChunkResult[], expectedSizes: readonly number[]): boolean {
  const ok = results.filter((r) => r.httpStatus === 201);
  if (ok.length < expectedSizes.length) return false;
  return expectedSizes.every((size, i) => ok[i]?.size === size);
}
