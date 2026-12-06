import { shell } from "../../oracles/adb.js";

/**
 * Hostile intents sent to the exported MainActivity while the vault is locked (MASVS-001). Each is an `am start` with a
 * component, so it goes to Bitwarden whatever else could handle it. Schemes and hosts are the manifest's own (source lines:
 * AndroidManifest.xml 80 to 82 otpauth://totp, 100 bitwarden scheme, 203 to 204 bitwarden://sso-callback). The values are
 * fake: no real code, state or secret.
 */
export interface HostileIntent {
  readonly name: string;
  readonly args: readonly string[];
}

const FORGED_STATE = "p3bw-forged-state";

export function hostileIntents(pkg: string, component: string): HostileIntent[] {
  const target = ["-n", `${pkg}/${component}`];
  return [
    {
      name: "forged sso-callback",
      args: [
        "-a",
        "android.intent.action.VIEW",
        "-d",
        `bitwarden://sso-callback?code=p3bw-forged-code\\&state=${FORGED_STATE}`,
        ...target,
      ],
    },
    {
      name: "otpauth totp link",
      args: [
        "-a",
        "android.intent.action.VIEW",
        "-d",
        "otpauth://totp/p3bw:forged?secret=JBSWY3DPEHPK3PXP\\&issuer=p3bw",
        ...target,
      ],
    },
    {
      name: "duo-callback",
      args: [
        "-a",
        "android.intent.action.VIEW",
        "-d",
        `bitwarden://duo-callback?code=p3bw-forged\\&state=${FORGED_STATE}`,
        ...target,
      ],
    },
    {
      name: "empty extras",
      args: [
        "-a",
        "android.intent.action.SEND",
        "-t",
        "text/plain",
        "--es",
        "android.intent.extra.TEXT",
        "''",
        "--es",
        "android.intent.extra.SUBJECT",
        "''",
        ...target,
      ],
    },
    {
      name: "oversized extra",
      args: [
        "-a",
        "android.intent.action.SEND",
        "-t",
        "text/plain",
        "--es",
        "android.intent.extra.TEXT",
        `'${"A".repeat(40_000)}'`,
        ...target,
      ],
    },
    { name: "unknown action", args: ["-a", "p3bw.forged.ACTION", ...target] },
  ];
}

export async function sendIntent(intent: HostileIntent): Promise<string> {
  return (await shell(`am start -W ${intent.args.join(" ")}`)).replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Fatal-exception lines of a logcat dump that name the package (counts only are reported by callers). */
export function fatalCrashes(logcat: string, pkg: string): string[] {
  const lines = logcat.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/FATAL EXCEPTION/.test(line) && lines.slice(i, i + 4).some((l) => l.includes(`Process: ${pkg}`)))
      out.push(line);
    if (/ANR in /.test(line) && line.includes(pkg)) out.push(line);
  }
  return out;
}
