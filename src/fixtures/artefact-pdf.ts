import { adb, shell } from "../oracles/adb.js";

/** The generated fixture: one page, one large dark text run, xref offsets computed from the bytes written. */
export const FIXTURE_NAME = "artefact-smoke-fixture.pdf";
export const FIXTURE_TEXT = "ARTEFACT SMOKE";
/** Where the system picker lists it. Never the app's private storage. */
export const FIXTURE_DIR = "/sdcard/Download";
export const FIXTURE_PATH = `${FIXTURE_DIR}/${FIXTURE_NAME}`;

/** A valid one-page PDF, byte for byte the same on every call. */
export function buildPdf(text: string = FIXTURE_TEXT): Buffer {
  if (!/^[A-Za-z0-9 -]+$/.test(text)) throw new Error("buildPdf: text outside the plain set");
  const stream = `BT /F1 64 Tf 40 380 Td (${text}) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${String(Buffer.byteLength(stream, "latin1"))} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(body, "latin1");
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${entries}`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefAt)}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** Pushes the fixture where the picker can list it. The file bytes are written on the runner first by the caller. */
export async function placeFixture(localPath: string): Promise<void> {
  await adb(["push", localPath, FIXTURE_PATH]);
  // The picker lists what the media store knows, so announce the new file.
  await shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${FIXTURE_PATH}`);
}

export async function removeFixture(): Promise<void> {
  await shell(`rm -f ${FIXTURE_PATH}`);
}

export async function fixtureExists(): Promise<boolean> {
  return (await shell(`ls ${FIXTURE_PATH} 2>/dev/null; echo done`)).includes(FIXTURE_NAME);
}

/** True once MediaStore knows the file, which is what the system picker lists. */
export async function mediaStoreHasFixture(): Promise<boolean> {
  const rows = await shell(
    `content query --uri content://media/external/file --projection _id:_display_name --where "_display_name='${FIXTURE_NAME}'"`,
  );
  return rows.includes(`_display_name=${FIXTURE_NAME}`);
}
