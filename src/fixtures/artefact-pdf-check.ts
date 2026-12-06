/**
 * Is this file a well-formed PDF? A guard classifier: valid only when the header, the end marker, `startxref` and the
 * cross-reference data agree; invalid on any doubt. A classic table is checked entry by entry (every in-use entry must
 * point at `<n> <gen> obj`). A cross-reference stream (PDF 1.5) is accepted when `startxref` points at an object that
 * names /XRef, and is reported as that kind, because its entries are not read here.
 */
export interface PdfVerdict {
  readonly valid: boolean;
  readonly kind: "classic" | "xref-stream" | "none";
  readonly reason: string;
}

const bad = (reason: string): PdfVerdict => ({ valid: false, kind: "none", reason });

export function checkPdf(pdf: Buffer): PdfVerdict {
  try {
    if (pdf.length < 32) return bad("too short");
    if (pdf.toString("latin1", 0, 5) !== "%PDF-") return bad("no %PDF- header");
    const tail = pdf.toString("latin1", Math.max(0, pdf.length - 1024));
    const eof = tail.lastIndexOf("%%EOF");
    if (eof === -1) return bad("no %%EOF in the last 1024 bytes");
    const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail.slice(0, eof + 5));
    if (start === null) return bad("no startxref before %%EOF");
    const xrefAt = Number(start[1]);
    if (!Number.isSafeInteger(xrefAt) || xrefAt <= 0 || xrefAt >= pdf.length)
      return bad("startxref is outside the file");
    const head = pdf.toString("latin1", xrefAt, Math.min(pdf.length, xrefAt + 64));
    if (/^\d+\s+\d+\s+obj\b/.test(head)) {
      const object = pdf.toString("latin1", xrefAt, Math.min(pdf.length, xrefAt + 400));
      return /\/Type\s*\/XRef/.test(object)
        ? { valid: true, kind: "xref-stream", reason: "startxref points at an /XRef stream object" }
        : bad("startxref points at an object that is not an /XRef stream");
    }
    if (!head.startsWith("xref")) return bad("startxref does not point at xref");
    const body = pdf.toString("latin1", xrefAt, pdf.length);
    const lines = body.split(/\r?\n/);
    let i = 1;
    let checked = 0;
    while (i < lines.length) {
      const section = /^(\d+) (\d+)\s*$/.exec(lines[i] ?? "");
      if (section === null) break;
      const first = Number(section[1]);
      const count = Number(section[2]);
      i++;
      for (let k = 0; k < count; k++, i++) {
        const row = /^(\d{10}) (\d{5}) ([nf])\s*$/.exec(lines[i] ?? "");
        if (row === null) return bad(`bad xref row ${String(first + k)}`);
        if (row[3] === "n") {
          const at = Number(row[1]);
          const found = pdf.toString("latin1", at, Math.min(pdf.length, at + 32));
          if (!new RegExp(`^${String(first + k)} ${String(Number(row[2]))} obj\\b`).test(found)) {
            return bad(`xref entry ${String(first + k)} does not point at its object`);
          }
          checked++;
        }
      }
    }
    if (checked === 0) return bad("the xref table has no in-use entries");
    if (!/^trailer\b/.test(lines[i] ?? "")) return bad("no trailer after the xref table");
    return { valid: true, kind: "classic", reason: `ok, ${String(checked)} objects` };
  } catch (error) {
    return bad(`unreadable: ${error instanceof Error ? error.message : "error"}`);
  }
}
