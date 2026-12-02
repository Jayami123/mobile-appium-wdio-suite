/**
 * Fetches the pinned release APKs into .cache/apks/ and verifies size and SHA-256 against apps/pins.json.
 * Fails closed: a mismatching cached file is never overwritten; it must be removed by hand.
 * Prints product names and asset names only, never URLs or tokens.
 */
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { selectPins } from "../src/apks/select.js";
import { parsePins, sha256Hex, verifyAgainstPin, type ApkPin } from "../src/apks/verify.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CACHE = join(ROOT, ".cache", "apks");

async function sha256OfFile(path: string): Promise<{ size: number; sha256: string }> {
  const bytes = await readFile(path);
  return { size: bytes.length, sha256: sha256Hex(bytes) };
}

async function download(pin: ApkPin, dest: string): Promise<void> {
  const response = await fetch(pin.downloadUrl, { redirect: "follow" });
  if (!response.ok || !response.body)
    throw new Error(`${pin.product}: download failed with HTTP ${String(response.status)}`);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(dest));
}

async function fetchOne(pin: ApkPin): Promise<void> {
  await mkdir(CACHE, { recursive: true });
  const target = join(CACHE, pin.assetName);
  const existing = await stat(target).then(
    () => true,
    () => false,
  );
  if (existing) {
    const current = await sha256OfFile(target);
    const result = verifyAgainstPin(pin, current.size, current.sha256);
    if (result.ok) {
      console.log(`apks: ${pin.product} ${pin.assetName} already cached and verified`);
      return;
    }
    throw new Error(
      `apks: ${pin.product} cached file fails verification (${result.reason}); remove it by hand, not overwritten`,
    );
  }
  const partial = `${target}.partial`;
  await rm(partial, { force: true });
  await download(pin, partial);
  const got = await sha256OfFile(partial);
  const result = verifyAgainstPin(pin, got.size, got.sha256);
  if (!result.ok) {
    await rm(partial, { force: true });
    throw new Error(`apks: ${pin.product} download fails verification (${result.reason}); discarded`);
  }
  await rename(partial, target);
  console.log(`apks: ${pin.product} ${pin.assetName} fetched and verified (${String(got.size)} bytes)`);
}

async function main(): Promise<void> {
  const pinsText = await readFile(join(ROOT, "apps", "pins.json"), "utf8");
  const pins = parsePins(pinsText);
  for (const pin of selectPins(pins, process.env["APKS_ONLY"])) {
    await fetchOne(pin);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "apks: unknown error");
  process.exitCode = 1;
});
