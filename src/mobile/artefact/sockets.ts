/**
 * The sockets of one uid, from /proc/net/tcp, tcp6, udp and udp6 (read as root on the device; names of fields only, no payload). A line is
 * `sl local_address rem_address st tx:rx tr:when retrnsmt uid timeout inode ...`, addresses as hex `ADDR:PORT` (IPv4 little-endian per word).
 * Guard classifier: an address it cannot read counts as NON-loopback, so a doubt is reported, never hidden.
 */
export interface SocketRow {
  readonly file: string;
  readonly local: string;
  readonly remote: string;
  readonly state: string;
  readonly uid: number;
}

export function parseProcNet(file: string, text: string): SocketRow[] {
  const rows: SocketRow[] = [];
  for (const line of text.split(/\r?\n/).slice(1)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 8) continue;
    const uid = Number(f[7]);
    if (!Number.isInteger(uid) || f[1] === undefined || f[2] === undefined || f[3] === undefined) continue;
    rows.push({ file, local: f[1], remote: f[2], state: f[3], uid });
  }
  return rows;
}

const word = (hex: string): string => hex.match(/../g)?.reverse().join("") ?? "";

/** The IPv4 address of a 32-bit hex word in /proc order, as dotted text. */
function v4(hex: string): string {
  const bytes = word(hex).match(/../g);
  return bytes === null || bytes.length !== 4 ? "?" : bytes.map((b) => String(parseInt(b, 16))).join(".");
}

export function addressText(address: string): string {
  const [host = "", port = ""] = address.split(":");
  const portNumber = port === "" ? "?" : String(parseInt(port, 16));
  if (host.length === 8) return `${v4(host)}:${portNumber}`;
  if (host.length === 32) {
    const words = host.match(/.{8}/g) ?? [];
    // IPv4-mapped (::ffff:a.b.c.d) is 00000000 00000000 FFFF0000 <v4>, each 32-bit word printed little-endian.
    if (words[0] === "00000000" && words[1] === "00000000" && words[2] === "FFFF0000")
      return `::ffff:${v4(words[3] ?? "")}:${portNumber}`;
    if (words.join("") === "00000000000000000000000001000000") return `::1:${portNumber}`;
    if (words.join("") === "00000000000000000000000000000000") return `::0:${portNumber}`;
    return `ipv6:${host}:${portNumber}`;
  }
  return `?:${portNumber}`;
}

export function isLoopbackOrAny(address: string): boolean {
  const text = addressText(address);
  return (
    /^(127\.\d+\.\d+\.\d+|0\.0\.0\.0):/.test(text) || /^::(1|0|ffff:127\.\d+\.\d+\.\d+|ffff:0\.0\.0\.0):/.test(text)
  );
}

/** A row that has a REMOTE end that is neither loopback nor unspecified: a real connection (or datagram peer) off the device. */
export function offDeviceRows(rows: readonly SocketRow[], uid: number): SocketRow[] {
  return rows.filter((r) => r.uid === uid && !isLoopbackOrAny(r.remote));
}

/** Rows of the uid whose LOCAL end is bound to a non-loopback, non-any address: it would be reachable off the device. */
export function exposedListeners(rows: readonly SocketRow[], uid: number): SocketRow[] {
  return rows.filter((r) => r.uid === uid && !isLoopbackOrAny(r.local));
}
