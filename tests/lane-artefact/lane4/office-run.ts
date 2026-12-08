import { browser } from "@wdio/globals";
import { classifyOutcome } from "../../../src/mobile/artefact/outcome.js";
import { pullBytes, placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { pidOf } from "../../../src/mobile/artefact/process-death.js";
import { deviceSh } from "../../../src/mobile/artefact/sh.js";
import { ARTEFACT, saveText } from "./support.js";
import { clearLogcat, shell } from "../../../src/oracles/adb.js";
import type { CaseRun } from "../lane1/support.js";
import { downloadsWith, LABEL_EXPORT_PDF, openMoreOptions, pollNoTaps, SAVED_RE, tapExactText } from "./route.js";
import { pdfText, searchPdf } from "./pdf-search.js";
import { extractedByName, unexpectedWrites } from "../../../src/mobile/artefact/office-writes.js";
import type { Note } from "./route.js";

/**
 * One Office or zip case run, shared by P3-AF-XXE-001 and P3-AF-ZIP-001. The file is placed through MediaStore and opened
 * through the picker. Within 10 s the result is either a viewer (opened) or the home screen again (refused), and the
 * elapsed time is measured. An opened file is exported through the viewer's More options ("Export as PDF") and the output
 * is pulled and searched for the sentinel. Writes are read as the difference of the files/ and cache/ listings: the only
 * new file allowed is the working copy of the document itself (the app copies every document into files/Documents/<hash>/
 * under its own name). Any other new file is a write that did not come from the document's name.
 */

export const REFUSAL_LIMIT_MS = 10_000;
const POLL_MS = 500;
const EXPORT_LIMIT_MS = 30_000;

export interface OfficeRun {
  readonly state: "opened" | "refused" | "unresolved";
  readonly elapsedMs: number;
  readonly alive: boolean;
  readonly errorWords: readonly string[];
  readonly exported: boolean;
  readonly exportBytes: number | undefined;
  readonly sentinelFound: boolean | undefined;
  readonly unexpectedWrites: readonly string[];
  readonly extracted: readonly string[];
  readonly exportText: string;
}

/** Every regular file under files/ and cache/, as root sees them. */
export async function fileSet(): Promise<Set<string>> {
  const out = await shell(
    "find /data/data/com.chethan616.clearpdf/files /data/data/com.chethan616.clearpdf/cache -type f 2>/dev/null | sort",
  );
  return new Set(out.split(/\r?\n/).filter((l) => l.startsWith("/data/data/")));
}

/**
 * The created files that are writes outside the app's own bookkeeping (src/mobile/artefact/office-writes.ts), and the ones
 * that end in a name taken from the zip (an extraction by name).
 */
export function writesOf(
  created: readonly string[],
  pkg: string,
  docName: string,
  entries: readonly string[],
): { readonly unexpected: string[]; readonly extracted: string[] } {
  return { unexpected: unexpectedWrites(created, pkg, docName), extracted: extractedByName(created, entries) };
}

/** Opens one document and records the result. Stops at the first decision the screen shows. */
export async function runOffice(
  c: CaseRun,
  name: string,
  bytes: Buffer,
  dir: string,
  note: Note,
  sentinel: string,
  entries: readonly string[] = [],
): Promise<OfficeRun> {
  const title = name.replace(/\.[^.]+$/, "");
  const placed = await placeBytes(name, bytes, undefined, 15_000);
  note(`${name}: listed ${String(placed.listed)}, ${String(bytes.length)} bytes`);
  if (!placed.listed) throw new Error(`${name}: not listed by MediaStore (harness)`);
  try {
    const before = await fileSet();
    await clearLogcat();
    const started = Date.now();
    await openThroughPicker(browser, c.app, c.common, name);
    let state: OfficeRun["state"] = "unresolved";
    let xml = "";
    while (Date.now() - started < REFUSAL_LIMIT_MS) {
      xml = await browser.getPageSource();
      const outcome = classifyOutcome(xml, title);
      if (outcome.kind === "viewer") {
        state = "opened";
        break;
      }
      if (xml.includes('content-desc="Create"')) {
        state = "refused";
        break;
      }
      await browser.pause(POLL_MS);
    }
    const elapsedMs = Date.now() - started;
    saveText(dir, `${title}-page.xml`, xml);
    const alive = (await pidOf(deviceSh, ARTEFACT)) !== undefined;
    const errorWords = [...xml.matchAll(/text="([^"]*(?:won't|can't|isn't|error|problem|couldn't)[^"]*)"/gi)].map(
      (m) => m[1] ?? "",
    );
    note(
      `${name}: state ${state} after ${String(elapsedMs)} ms, alive ${String(alive)}, error words ${JSON.stringify(errorWords)}`,
    );
    const after = await fileSet();
    const created = [...after].filter((p) => !before.has(p));
    const { unexpected: unexpectedWrites, extracted } = writesOf(created, "com.chethan616.clearpdf", name, entries);
    let exported = false;
    let exportBytes: number | undefined;
    let sentinelFound: boolean | undefined;
    let exportText = "";
    if (state === "opened") {
      await browser.pause(1000);
      const menuOk = await openMoreOptions(xml, note);
      if (menuOk) {
        const menu = await browser.getPageSource();
        if (await tapExactText(menu, LABEL_EXPORT_PDF, note)) {
          const done = await pollNoTaps((s) => SAVED_RE.test(s), EXPORT_LIMIT_MS, POLL_MS, note);
          exported = done.matched;
          for (const line of await downloadsWith(name.replace(/\.[^.]+$/, ""))) {
            const file = line.trim().split(/\s+/).pop() ?? "";
            if (!file.endsWith(".pdf")) continue;
            const bytesOut = await pullBytes(`/sdcard/Download/${file}`);
            exportBytes = bytesOut.length;
            sentinelFound = searchPdf(bytesOut, sentinel).found;
            exportText = pdfText(bytesOut);
            await removeFromDownloads(file).catch(() => undefined);
          }
        }
      }
    }
    note(
      `${name}: exported ${String(exported)} (${String(exportBytes)} bytes), sentinel ${String(sentinelFound)}, unexpected writes ${JSON.stringify(unexpectedWrites)}`,
    );
    return {
      state,
      elapsedMs,
      alive,
      errorWords,
      exported,
      exportBytes,
      sentinelFound,
      unexpectedWrites,
      extracted,
      exportText,
    };
  } finally {
    await removeFromDownloads(name).catch(() => undefined);
    await c.resetToHome(10_000, 10_000);
  }
}
