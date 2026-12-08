import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { entryTail, extractedByName, isAllowedWrite, unexpectedWrites } from "./office-writes.js";

const PKG = "com.chethan616.clearpdf";
const ROOT = `/data/data/${PKG}`;
const SHA24 = "9b73a4130e3278ac3696d676";
const SHA40 = "9b73a4130e3278ac3696d6760a7feaa6130742ca";
const DOC = "p3af-47756981846-xxe-001-control.docx";

void describe("isAllowedWrite: the app's own bookkeeping, as the control writes it", () => {
  void it("allows the working copy under its own name", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/Documents/${SHA24}/${DOC}`, PKG, DOC), true);
  });

  void it("allows the thumbnail of the document (cache/thumbs/<40 hex>.png)", () => {
    assert.equal(isAllowedWrite(`${ROOT}/cache/thumbs/${SHA40}.png`, PKG, DOC), true);
  });

  void it("allows files/recent.json", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/recent.json`, PKG, DOC), true);
  });

  void it("refuses a copy under a different name", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/Documents/${SHA24}/x.pdf`, PKG, DOC), false);
  });

  void it("refuses a hash of the wrong length", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/Documents/${SHA24}ab/${DOC}`, PKG, DOC), false);
    assert.equal(isAllowedWrite(`${ROOT}/cache/thumbs/${SHA40.slice(0, 39)}.png`, PKG, DOC), false);
  });

  void it("refuses paths outside the app's files and cache, and a different package", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/Documents/${SHA24}/${DOC}/../../../x`, PKG, DOC), false);
    assert.equal(isAllowedWrite(`/sdcard/Download/${DOC}`, PKG, DOC), false);
    assert.equal(isAllowedWrite(`/data/data/org.other/files/recent.json`, PKG, DOC), false);
  });

  void it("refuses a name that matches only as a prefix or a suffix", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/recent.json.bak`, PKG, DOC), false);
    assert.equal(isAllowedWrite(`${ROOT}/cache/thumbs/${SHA40}.png.tmp`, PKG, DOC), false);
  });

  void it("treats the docName as literal text (dots are not wildcards)", () => {
    assert.equal(isAllowedWrite(`${ROOT}/files/Documents/${SHA24}/aXdocx`, PKG, "a.docx"), false);
  });
});

void describe("unexpectedWrites", () => {
  void it("returns nothing for the control's own writes", () => {
    const created = [
      `${ROOT}/files/Documents/${SHA24}/${DOC}`,
      `${ROOT}/cache/thumbs/${SHA40}.png`,
      `${ROOT}/files/recent.json`,
    ];
    assert.deepEqual(unexpectedWrites(created, PKG, DOC), []);
  });

  void it("returns the writes that are not bookkeeping", () => {
    const stray = `${ROOT}/files/Documents/${SHA24}/x.xml`;
    assert.deepEqual(unexpectedWrites([`${ROOT}/files/recent.json`, stray], PKG, DOC), [stray]);
  });
});

void describe("entryTail and extractedByName", () => {
  void it("strips leading slashes and parent-directory segments from a zip entry name", () => {
    assert.equal(entryTail("../../x"), "x");
    assert.equal(entryTail("/abs/p3-probe-x"), "abs/p3-probe-x");
    assert.equal(entryTail("word/document.xml"), "word/document.xml");
  });

  void it("finds a created path that ends in an entry name", () => {
    const entries = ["../../x", "/abs/p3-probe-x", "customXml/item0.xml"];
    const created = [`${ROOT}/cache/x`, `${ROOT}/files/abs/p3-probe-x`, `${ROOT}/files/recent.json`];
    assert.deepEqual(extractedByName(created, entries), [`${ROOT}/cache/x`, `${ROOT}/files/abs/p3-probe-x`]);
  });

  void it("does not flag the bookkeeping of the control", () => {
    const entries = ["[Content_Types].xml", "_rels/.rels", "word/document.xml"];
    const created = [
      `${ROOT}/files/Documents/${SHA24}/${DOC}`,
      `${ROOT}/cache/thumbs/${SHA40}.png`,
      `${ROOT}/files/recent.json`,
    ];
    assert.deepEqual(extractedByName(created, entries), []);
  });
});
