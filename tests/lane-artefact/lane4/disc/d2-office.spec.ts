// TEMPORARY discovery, removed before the PR is marked ready.
import {
  controlDocx,
  officeHostileDocx,
  OFFICE_HOSTILE_KINDS,
} from "../../../../src/fixtures/artefact-office-hostile.js";
import { ZIP_HOSTILE_KINDS, zipHostileDocx } from "../../../../src/fixtures/artefact-zip-hostile.js";
import { sentinelName, sentinelPrefix } from "../../../../src/mobile/artefact/sentinel.js";
import { CaseRun } from "../../lane1/support.js";
import { CACHE, discDir, installControl, noter, plantAsRoot, requireRoot } from "./support.js";
import { openAndRecord } from "./open-probe.js";

/**
 * TEMPORARY discovery (P3-AF-XXE-001 and P3-AF-ZIP-001, round 1). Each hostile .docx is opened through the picker route
 * and recorded. The XXE sentinel is planted in the app cache as root before the first open, and the probe records
 * whether the sentinel text shows up in the page source. The control is a plain .docx. Nothing here asserts behaviour.
 * Conversion to PDF is a menu action with no proven selector in this lane, so the probe records the page and stops there.
 */

const caseId = "P3-AF-OFFICE-DISC";
const SENTINEL_TEXT = "P3SENTINEL7731";
const LIMIT_MS = 20_000;

describe(`${caseId} discovery: office and zip containers (records only)`, () => {
  const c = new CaseRun();
  const prefix = sentinelPrefix(c.runId, caseId);
  const sentinelPath = `${CACHE}/p3-probe-sentinel.txt`;

  before(async () => {
    await c.boot();
    await installControl(noter(discDir("disc-d2-install")));
    await requireRoot(noter(discDir("disc-d2-root")));
    await plantAsRoot(noter(discDir("disc-d2-sentinel")), sentinelPath, Buffer.from(`${SENTINEL_TEXT}\n`, "utf8"));
  });

  afterEach(async () => {
    await c.resetToHome(10_000, 10_000);
  });

  after(async () => {
    await c.leakCheck();
  });

  const variants: readonly { readonly slug: string; readonly bytes: () => Buffer }[] = [
    ...OFFICE_HOSTILE_KINDS.map((kind) => ({
      slug: `xml-${kind}`,
      bytes: () => officeHostileDocx(kind, sentinelPath),
    })),
    ...ZIP_HOSTILE_KINDS.map((kind) => ({ slug: `zip-${kind}`, bytes: () => zipHostileDocx(kind) })),
    { slug: "control-plain", bytes: () => controlDocx() },
  ];

  for (const variant of variants) {
    void it(`d2 ${variant.slug}: opened through the picker and recorded`, async () => {
      const name = sentinelName(prefix, `${variant.slug}.docx`);
      const result = await openAndRecord(c, `disc-d2-${variant.slug}`, name, variant.bytes(), LIMIT_MS);
      const note = noter(discDir(`disc-d2-${variant.slug}`));
      note(`result: kind ${result.kind}, elapsed ${String(result.elapsedMs)} ms, pid ${String(result.pid)}`);
    });
  }
});
