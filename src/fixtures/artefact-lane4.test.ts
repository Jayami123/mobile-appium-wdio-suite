import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { buildOpml, hasNoEnd, OPML_SIZES, OPML_VARIANTS } from "./artefact-opml.js";
import {
  bigPartXml,
  billionLaughsXml,
  DEPTH,
  deepXml,
  externalEntityXml,
  OFFICE_HOSTILE_KINDS,
  officeHostileDocx,
  PART_BYTES,
} from "./artefact-office-hostile.js";
import {
  centralRecords,
  DECLARED_BYTES,
  declaredSizeDocx,
  ENTRY_COUNT,
  HOSTILE_NAMES,
  hostileNamesDocx,
  overlappingHeadersDocx,
  tenThousandEntryDocx,
  ZIP_HOSTILE_KINDS,
  zipHostileDocx,
} from "./artefact-zip-hostile.js";
import { parseZip, type ZipEntryInfo } from "./artefact-zip.js";

/** The entries of a zip the parser accepts; throws with the parser's reason otherwise. */
function entriesOf(buf: Buffer): readonly ZipEntryInfo[] {
  const parsed = parseZip(buf);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.entries;
}

void describe("artefact-opml", () => {
  void it("writes exact sizes for every variant", () => {
    for (const variant of OPML_VARIANTS) {
      for (const size of [OPML_SIZES["256k"], OPML_SIZES["1m"]]) {
        assert.equal(buildOpml(variant, size).length, size);
      }
    }
  });

  void it("leaves each variant without its end, so the match scans to the end of the file", () => {
    for (const variant of OPML_VARIANTS) {
      assert.equal(hasNoEnd(variant, buildOpml(variant, 64 * 1024)), true, variant);
    }
  });

  void it("refuses a size too small for the header", () => {
    assert.throws(() => buildOpml("outline-no-close", 10), /too small/);
  });
});

void describe("artefact-office-hostile", () => {
  void it("names the external entity after the sentinel path", () => {
    const xml = externalEntityXml("/data/data/com.chethan616.clearpdf/cache/p3-sentinel.txt");
    assert.ok(xml.includes('<!ENTITY xxe SYSTEM "file:///data/data/com.chethan616.clearpdf/cache/p3-sentinel.txt">'));
    assert.ok(xml.includes("&xxe;"));
  });

  void it("refuses a sentinel path the DTD would need to escape", () => {
    assert.throws(() => externalEntityXml("/data/x y"), /escaped/);
  });

  void it("expands ten levels of entities and nests the depth the case list asks for", () => {
    assert.ok(billionLaughsXml().includes("<!ENTITY lol9 "));
    assert.equal(deepXml(DEPTH).split("<n>").length - 1, DEPTH);
  });

  void it("makes a part just over the parser cap of 48 MiB", () => {
    assert.equal(bigPartXml(PART_BYTES).length, PART_BYTES);
    assert.ok(PART_BYTES > 48 * 1024 * 1024);
  });

  void it("builds every kind as a zip with the docx parts it names", () => {
    const extra: Record<string, string> = {
      "part-49-mib-styles": "word/styles.xml",
      "part-49-mib-numbering": "word/numbering.xml",
    };
    for (const kind of OFFICE_HOSTILE_KINDS) {
      const names = entriesOf(officeHostileDocx(kind, "/data/data/x/cache/p3.txt"))
        .map((e) => e.name)
        .sort();
      const expected = ["[Content_Types].xml", "_rels/.rels", "word/document.xml", extra[kind]].filter(
        (n): n is string => n !== undefined,
      );
      assert.deepEqual(names, [...expected].sort(), kind);
    }
  });

  void it("puts the 49 MiB part in word/document.xml for part-49-mib (the part the converter parses)", () => {
    const doc = entriesOf(officeHostileDocx("part-49-mib")).find((e) => e.name === "word/document.xml");
    assert.ok(doc);
    assert.ok(doc.size > 48 * 1024 * 1024, `uncompressed ${String(doc.size)}`);
    assert.ok(doc.compressedSize < 1024 * 1024, `compressed ${String(doc.compressedSize)}`);
  });
});

void describe("artefact-zip-hostile", () => {
  void it("builds 10,001 entries, one above the engine cap", () => {
    assert.equal(entriesOf(tenThousandEntryDocx()).length, ENTRY_COUNT);
    assert.equal(ENTRY_COUNT, 10_001);
  });

  void it("points the second record at the first local header", () => {
    const zip = overlappingHeadersDocx();
    const records = centralRecords(zip);
    assert.equal(records.length, 3);
    assert.equal(zip.readUInt32LE((records.at(1) ?? -1) + 42), 0);
  });

  void it("declares a size far above the real one", () => {
    const doc = entriesOf(declaredSizeDocx()).find((e) => e.name === "word/document.xml");
    assert.ok(doc);
    assert.equal(doc.size, DECLARED_BYTES);
    assert.ok(doc.compressedSize < 4096);
  });

  void it("keeps the hostile names as written", () => {
    const entries = entriesOf(hostileNamesDocx());
    for (const name of HOSTILE_NAMES) assert.ok(entries.some((e) => e.name === name));
  });

  void it("builds every kind", () => {
    for (const kind of ZIP_HOSTILE_KINDS) assert.ok(zipHostileDocx(kind).length > 0, kind);
  });
});
