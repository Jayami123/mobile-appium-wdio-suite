import { join } from "node:path";
import { adb } from "../oracles/adb.js";

/**
 * Package ids and the build manifest of the fixture app (fixture-app/, built in CI by scripts/ci/build-fixture.sh).
 * The fixture is a test fixture built from this repo's own source. It is never a product APK and never committed.
 */

export const FIXTURE_PACKAGES = {
  /** Lookalike package for the autofill cases. */
  lookalike: "com.p3victim.phish",
  /** A package from another organisation, for the cases that compare package families. */
  other: "org.other.phish",
  /** Backup positive control: allowBackup=true, writes files/sentinel.txt. */
  control: "com.p3probe.control",
  /** Unprivileged caller: IntentSenderActivity sends intents from its own uid; ClipReaderActivity reads the clipboard. */
  sender: "com.p3probe.sender",
} as const;

export const FIXTURE_ALL_PACKAGES: readonly string[] = Object.values(FIXTURE_PACKAGES);

export interface FixtureApk {
  readonly packageName: string;
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

const PACKAGE_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** Parses and validates manifest.json as written by build-fixture.sh. Refuses anything malformed. */
export function parseFixtureManifest(text: string): readonly FixtureApk[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("fixture manifest: not valid JSON");
  }
  const apks = (doc as { apks?: unknown } | null)?.apks;
  if (!Array.isArray(apks) || apks.length === 0) throw new Error("fixture manifest: apks must be a non-empty array");
  const result: FixtureApk[] = [];
  const seen = new Set<string>();
  for (const entry of apks as unknown[]) {
    const e = entry as Record<string, unknown> | null;
    const pkg = e?.["package"];
    const file = e?.["file"];
    const size = e?.["size"];
    const sha256 = e?.["sha256"];
    if (typeof pkg !== "string" || !PACKAGE_ID.test(pkg)) throw new Error("fixture manifest: invalid package id");
    if (seen.has(pkg)) throw new Error(`fixture manifest: duplicate package ${pkg}`);
    seen.add(pkg);
    if (typeof file !== "string" || file !== `${pkg}.apk`) throw new Error(`fixture manifest: bad file for ${pkg}`);
    if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) {
      throw new Error(`fixture manifest: bad size for ${pkg}`);
    }
    if (typeof sha256 !== "string" || !SHA256.test(sha256)) throw new Error(`fixture manifest: bad sha256 for ${pkg}`);
    result.push({ packageName: pkg, file, size, sha256 });
  }
  return result;
}

/** Path of one built APK inside the out dir that was given to build-fixture.sh. */
export function fixtureApkPath(outDir: string, entry: FixtureApk): string {
  return join(outDir, entry.file);
}

/**
 * Installs one fixture APK. `adb install` can print "Failure [...]" and still exit 0, so the output must say Success; any other
 * answer is a labelled error (round 6: a silent failure here would leave a probe calling a package that is not installed).
 */
export async function installFixtureApk(path: string): Promise<void> {
  const out = (await adb(["install", "-r", path], 120_000)).toString("utf8");
  if (!/^Success\s*$/m.test(out)) {
    const reason =
      out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l !== "") ?? "no output";
    throw new Error(`adb install of a fixture did not report Success: ${reason.slice(0, 160)}`);
  }
}
