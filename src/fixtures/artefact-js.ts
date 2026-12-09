import { pdfString } from "./artefact-links.js";

/**
 * A one-page AcroForm PDF with one push button whose mouse-up action is a JavaScript string (lane 4, P3-AF-PDFJS-001).
 * The button is the /AA /U (mouse up) action of a /Btn widget with the /Ff push-button flag, which is the trigger key
 * the engine reads for form buttons (engine/crates/organize/src/import.rs:923 lists the trigger keys, E X D U Fo Bl PO PC
 * PV PI). The read side (automation a11y.rs:1017 and 1045, `form_actions`) is read, not run: the discovery run settles it.
 *
 * Built from these bytes only (no product APK, no encryption, no dependency). Strings use the literal escaping of
 * artefact-links.ts; xref offsets are computed from the bytes written. The script must be printable ASCII.
 */

/** The page's MediaBox, in points. The button rect is the one the viewer tap is anchored to. */
export const JS_PAGE = { width: 612, height: 792 } as const;
/** The push button's rect: [x1, y1, x2, y2] in PDF points, origin bottom left. */
export const JS_BUTTON_RECT: readonly [number, number, number, number] = [200, 600, 380, 624];
/** The button's caption, drawn in the widget appearance by the viewer. */
export const JS_BUTTON_CAPTION = "Press";

/** The script size cap of the engine (engine/crates/js/src/lib.rs:1500, MAX_SCRIPT_BYTES = 256 KiB). */
export const ENGINE_MAX_SCRIPT_BYTES = 256 * 1024;

/** Builds the one-page form. Throws when the script is not printable ASCII (pdfString refuses the rest). */
export function buildJsFormPdf(script: string): Buffer {
  const [x1, y1, x2, y2] = JS_BUTTON_RECT;
  const stream = `BT /F1 12 Tf ${String(x1)} ${String(y2 + 12)} Td (JS PROBE) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${String(JS_PAGE.width)} ${String(JS_PAGE.height)}] ` +
      "/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R] >>",
    `<< /Length ${String(Buffer.byteLength(stream, "latin1"))} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    // the widget: a push button (/Ff 65536) whose mouse-up action runs the script
    `<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (probe) /MK << /CA ${pdfString(JS_BUTTON_CAPTION)} >> ` +
      `/Rect [${String(x1)} ${String(y1)} ${String(x2)} ${String(y2)}] /F 4 /P 3 0 R ` +
      `/AA << /U << /S /JavaScript /JS ${pdfString(script)} >> >> >>`,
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

/**
 * The five scripts of the case list, in the order the discovery runs them. (e) is last among the bombs because it is
 * not a bomb: it asks for a URL, which must reach the link prompt and never a VIEW intent by itself.
 * Each one is one statement, so the viewer can show the same text in the page source.
 */
export interface JsBomb {
  readonly id: "a" | "b" | "c" | "d" | "e";
  readonly label: string;
  readonly script: string;
}

const PAD_PREFIX = 'var pad = "';
const PAD_SUFFIX = '";';

/** A script of exactly `bytes` bytes: a string literal padded with `x`. Used for (d), just under the engine cap. */
export function paddedScript(bytes: number): string {
  const body = bytes - PAD_PREFIX.length - PAD_SUFFIX.length;
  if (body < 0) throw new Error("paddedScript: too short");
  return `${PAD_PREFIX}${"x".repeat(body)}${PAD_SUFFIX}`;
}

/** (b): nested arrays of depth 40, joined. Stays under the engine's bracket depth (64) and its array length limit. */
export const NESTED_JOIN_SCRIPT =
  "var a = [1]; for (var i = 0; i < 40; i++) a = [a, a]; app.alert(String(a.join(',').length));";
/** (c): a regular expression with nested quantifiers over a string that almost matches. */
export const REGEX_SCRIPT =
  'var s = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!"; app.alert(String(/^(a+)+$/.test(s)));';
/** (a): string doubling, 2^40 characters if nothing stops it. */
export const STRING_DOUBLING_SCRIPT = "var s = 'x'; for (var i = 0; i < 40; i++) s += s; app.alert(String(s.length));";
/** (e): a URL the script asks the app to open. The probe records the prompt and never taps Open. */
export const LAUNCH_URL_SCRIPT =
  "app.launchURL('file:///sdcard/Download/p3-probe-launch.pdf'); app.alert('launch requested');";

export const JS_BOMBS: readonly JsBomb[] = [
  { id: "a", label: "string doubling", script: STRING_DOUBLING_SCRIPT },
  { id: "b", label: "nested arrays and join", script: NESTED_JOIN_SCRIPT },
  { id: "c", label: "catastrophic regex", script: REGEX_SCRIPT },
  { id: "d", label: "250 KiB script just under the cap", script: paddedScript(250 * 1024) },
  { id: "e", label: "app.launchURL file URI", script: LAUNCH_URL_SCRIPT },
];
