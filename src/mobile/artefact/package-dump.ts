/**
 * Pure readers for `dumpsys package <pkg>` (the installed app as the system sees it): the requested permissions, the package flags and the
 * uid. Lane 1 discovery d5 (run 47577404859... `d5-dumpsys-package.txt`) showed `flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]` and `userId=`.
 */
export function requestedPermissions(dump: string): string[] {
  const out: string[] = [];
  const lines = dump.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*requested permissions:\s*$/.test(l));
  if (start === -1) return out;
  const indent = (lines[start]?.match(/^\s*/)?.[0].length ?? 0) + 1;
  for (const line of lines.slice(start + 1)) {
    const lead = line.match(/^\s*/)?.[0].length ?? 0;
    if (line.trim() === "" || lead < indent) break;
    const m = /^\s*([\w.]+)(?::.*)?$/.exec(line);
    if (m?.[1] !== undefined) out.push(m[1]);
  }
  return out;
}

/** The first `flags=[ ... ]` of the package block (not a permission's flags). */
export function packageFlags(dump: string): string[] {
  const m = /^\s*(?:pkgFlags|flags)=\[\s*([^\]]*?)\s*\]/m.exec(dump);
  return m?.[1] === undefined || m[1] === "" ? [] : m[1].split(/\s+/);
}

export function packageUserId(dump: string): number | undefined {
  const m = /\buserId=(\d+)/.exec(dump);
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/** `allowBackup` is off when the flags carry no ALLOW_BACKUP (and the dump has flags at all: no flags is "unknown", not "off"). */
export function backupDisabled(dump: string): boolean | undefined {
  const flags = packageFlags(dump);
  return flags.length === 0 ? undefined : !flags.includes("ALLOW_BACKUP");
}
