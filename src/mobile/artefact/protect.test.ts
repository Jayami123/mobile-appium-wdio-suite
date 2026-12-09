import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { centreOfBox, clickableParentOfText } from "./name-pick.js";
import { parseNodes } from "./nodes.js";
import {
  BUSY_SETTING_PASSWORD,
  busyShown,
  type CopyFacts,
  countSecret,
  describeCopy,
  editFieldsByTop,
  labelledClickable,
  leakedCopies,
  newProbePassword,
  OUT_NAME,
  ownedByPrefix,
  pdfFacts,
  promptSubmit,
  removableOutNames,
  saveSafe,
  scrubbedNote,
  scrubSecret,
} from "./protect.js";

/** One start tag as UiAutomator2 writes it (the attributes the helpers read). */
function node(
  cls: string,
  a: {
    text?: string;
    desc?: string;
    clickable?: boolean;
    enabled?: boolean;
    password?: boolean;
    selected?: boolean;
    bounds: string;
  },
): string {
  return `<${cls} text="${a.text ?? ""}" content-desc="${a.desc ?? ""}" clickable="${String(a.clickable ?? false)}" enabled="${String(a.enabled ?? true)}" password="${String(a.password ?? false)}" selected="${String(a.selected ?? false)}" bounds="${a.bounds}" />`;
}

const hierarchy = (...nodes: string[]): string =>
  `<hierarchy index="0" class="hierarchy">${nodes.join("")}</hierarchy>`;

const TEXT = "android.widget.TextView";
const EDIT = "android.widget.EditText";
const VIEW = "android.view.View";

/** The Encryption screen as the round-4 dump gives it (bounds and labels as recorded; the other nodes trimmed). */
const encryption = hierarchy(
  node(TEXT, { text: "Encryption", bounds: "[24,76][151,109]" }),
  node(VIEW, { clickable: true, bounds: "[8,241][119,289]" }),
  node(TEXT, { text: "Set password", bounds: "[16,253][111,275]" }),
  node(VIEW, { clickable: true, bounds: "[133,241][279,289]" }),
  node(TEXT, { text: "Remove password", bounds: "[141,253][271,275]" }),
  node(EDIT, { clickable: true, password: true, bounds: "[70,371][246,419]" }),
  node(VIEW, { desc: "New password", bounds: "[70,384][246,405]" }),
  node(VIEW, { clickable: true, bounds: "[244,370][292,418]" }),
  node(EDIT, { clickable: true, password: true, bounds: "[70,441][246,489]" }),
  node(VIEW, { desc: "Repeat the password", bounds: "[70,454][246,475]" }),
  node(VIEW, { clickable: true, bounds: "[143,574][296,624]" }),
  node(VIEW, { desc: "Set password", bounds: "[153,574][296,624]" }),
  node(TEXT, { text: "Set password", bounds: "[177,590][272,609]" }),
);

void describe("protect: the password and the scrubbing", () => {
  void it("generates 18 lowercase hex characters from 9 random bytes", () => {
    assert.match(newProbePassword(), /^[0-9a-f]{18}$/);
    assert.equal(
      newProbePassword(() => Buffer.alloc(9, 0xab)),
      "ab".repeat(9),
    );
  });

  void it("refuses a password of the wrong size", () => {
    assert.throws(() => newProbePassword(() => Buffer.alloc(8, 1)), /unexpected shape/);
  });

  void it("replaces every occurrence of the secret and nothing else", () => {
    assert.equal(scrubSecret("a=f00d; b=f00d; c=f00d1", "f00d"), "a=***; b=***; c=***1");
    assert.equal(scrubSecret("no secret here", "f00d"), "no secret here");
  });

  void it("refuses an empty secret instead of scrubbing nothing", () => {
    assert.throws(() => scrubSecret("text", ""), /empty secret/);
  });

  void it("saveSafe writes only the scrubbed text and counts the replacements", () => {
    const dir = mkdtempSync(join(tmpdir(), "p3af-protect-"));
    try {
      const secret = "0123456789abcdef01";
      const text = `<EditText text="${secret}"/><EditText text="${secret}"/>`;
      const replaced = saveSafe(dir, "dump.xml", text, secret);
      assert.equal(replaced, 2);
      const written = readFileSync(join(dir, "dump.xml"), "utf8");
      assert.equal(written, '<EditText text="***"/><EditText text="***"/>');
      assert.equal(written.includes(secret), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  void it("saveSafe with an injected writer never reaches the disk and keeps the path inside the folder", () => {
    const seen: { path: string; data: string }[] = [];
    const replaced = saveSafe("/x/dir", "a.txt", "pw=secret1", "secret1", (path, data) => seen.push({ path, data }));
    assert.equal(replaced, 1);
    assert.deepEqual(seen, [{ path: "/x/dir/a.txt", data: "pw=***" }]);
  });

  void it("a note writer scrubs each line before it is written", () => {
    const lines: string[] = [];
    scrubbedNote((line) => lines.push(line), "beadfeed")("typed beadfeed, 8 characters");
    assert.deepEqual(lines, ["typed ***, 8 characters"]);
  });

  void it("counts the secret in raw bytes without recording a position", () => {
    assert.equal(countSecret(Buffer.from("xx9ab9ab"), "9ab"), 2);
    assert.equal(countSecret(Buffer.from("nothing"), "9ab"), 0);
    assert.throws(() => countSecret(Buffer.from("x"), ""), /empty secret/);
  });

  void it("pdfFacts reads the magic, the encryption key and the sentinel from literal bytes", () => {
    const enc = Buffer.from("%PDF-1.7\n1 0 obj << /Encrypt 5 0 R >> endobj\n(P3-LEAK-SENTINEL) Tj");
    assert.deepEqual(pdfFacts(enc, "P3-LEAK-SENTINEL"), {
      head8: "%PDF-1.7",
      encryptKey: true,
      pdfMagic: true,
      sentinel: true,
    });
    const plain = Buffer.from([0x00, 0x01, 0x41, 0x42]);
    assert.deepEqual(pdfFacts(plain, "P3-LEAK-SENTINEL"), {
      head8: "\\x00\\x01AB",
      encryptKey: false,
      pdfMagic: false,
      sentinel: false,
    });
  });

  void it("busyShown matches the busy text only", () => {
    assert.equal(BUSY_SETTING_PASSWORD, "Setting password…");
    assert.equal(busyShown(hierarchy(node(TEXT, { text: BUSY_SETTING_PASSWORD, bounds: "[0,0][10,10]" }))), true);
    assert.equal(busyShown(encryption), false);
  });
});

void describe("protect: names owned by the run prefix", () => {
  const prefix = "p3af-47693093698-leak-disc-";

  void it("keeps plain names under the prefix, including the app's underscore suffix", () => {
    const names = [
      `${prefix}plain.pdf`,
      `${prefix}plain_protected.pdf`,
      `${prefix}plain (1).pdf`,
      "p3af-47693093698-print-disc-other.pdf",
      "artefact-smoke-fixture.pdf",
    ];
    assert.deepEqual(ownedByPrefix(names, prefix), {
      owned: [`${prefix}plain.pdf`, `${prefix}plain_protected.pdf`, `${prefix}plain (1).pdf`],
      refused: [],
    });
  });

  void it("refuses, and does not remove, a prefixed name with characters outside the plain set", () => {
    assert.deepEqual(ownedByPrefix([`${prefix}bad'name.pdf`], prefix), {
      owned: [],
      refused: [`${prefix}bad'name.pdf`],
    });
  });

  void it("refuses a prefix that is not a QA prefix", () => {
    assert.throws(() => ownedByPrefix(["x"], "/sdcard/"), /not a QA prefix/);
  });
});

void describe("protect: picks on the Encryption screen", () => {
  void it("finds the Set password tab above the fields and reads its selected flag", () => {
    const tab = labelledClickable(encryption, "Set password", { maxTop: 371 });
    assert.deepEqual(tab, {
      kind: "one",
      box: { left: 8, top: 241, right: 119, bottom: 289 },
      bounds: "[8,241][119,289]",
      selected: false,
      enabled: true,
    });
  });

  void it("finds the action pill below the fields, and not the tab with the same label", () => {
    assert.deepEqual(labelledClickable(encryption, "Set password", { minTop: 489 }), {
      kind: "one",
      box: { left: 143, top: 574, right: 296, bottom: 624 },
      bounds: "[143,574][296,624]",
      selected: false,
      enabled: true,
    });
  });

  void it("is ambiguous without a window (the tab and the action share the label)", () => {
    assert.deepEqual(labelledClickable(encryption, "Set password", {}), { kind: "ambiguous", count: 2 });
  });

  void it("is none for a label that is absent", () => {
    assert.deepEqual(labelledClickable(encryption, "Print", {}), { kind: "none" });
  });

  void it("reuses the clickable-parent containment: the smallest clickable node wins over a full-screen root", () => {
    const xml = hierarchy(
      node(VIEW, { clickable: true, bounds: "[0,0][320,640]" }),
      node(VIEW, { clickable: true, bounds: "[72,272][308,313]" }),
      node(TEXT, { text: "Encryption", bounds: "[96,283][284,302]" }),
    );
    assert.deepEqual(clickableParentOfText(xml, "Encryption"), {
      kind: "one",
      text: parseNodes(xml)[2],
      parent: parseNodes(xml)[1],
      box: { left: 72, top: 272, right: 308, bottom: 313 },
    });
  });

  void it("sorts the fields by top and selects each by its document index among EditTexts", () => {
    const xml = hierarchy(
      node(EDIT, { password: true, bounds: "[70,441][246,489]" }),
      node(EDIT, { password: true, bounds: "[70,371][246,419]" }),
    );
    const fields = editFieldsByTop(xml);
    assert.deepEqual(
      fields.map((f) => [f.instance, f.bounds, f.password, f.hint]),
      [
        [1, "[70,371][246,419]", true, undefined],
        [0, "[70,441][246,489]", true, undefined],
      ],
    );
    assert.equal(fields[0]?.selector, 'android=new UiSelector().className("android.widget.EditText").instance(1)');
  });

  void it("records a text length, never the text", () => {
    const xml = hierarchy(node(EDIT, { password: true, bounds: "[70,371][246,419]" }).replace('text=""', 'text="abc"'));
    assert.equal(editFieldsByTop(xml)[0]?.textLength, 3);
  });
});

void describe("protect: the protected prompt's submit (the OK button)", () => {
  /** The round-5 prompt at the password step, as protected-prompt-source.xml gives it (bounds and labels as recorded). */
  const prompt = hierarchy(
    node(VIEW, { clickable: true, bounds: "[0,0][320,640]" }),
    node(VIEW, { clickable: true, bounds: "[24,143][296,498]" }),
    node(TEXT, { text: "Enter password", bounds: "[46,225][227,258]" }),
    node(EDIT, { clickable: true, password: true, bounds: "[46,367][274,415]" }),
    node(TEXT, { text: "Password", bounds: "[62,381][125,400]" }),
    node(VIEW, { clickable: true, bounds: "[122,433][210,481]" }),
    node(TEXT, { text: "Cancel", bounds: "[148,448][194,467]" }),
    node(VIEW, { clickable: true, bounds: "[210,433][274,481]" }),
    node(TEXT, { text: "OK", bounds: "[236,448][258,467]" }),
  );

  void it("picks the clickable ancestor of the exact OK text, never Cancel, and taps its centre", () => {
    const pick = promptSubmit(prompt, 415);
    assert.deepEqual(pick, {
      kind: "one",
      box: { left: 210, top: 433, right: 274, bottom: 481 },
      bounds: "[210,433][274,481]",
      selected: false,
      enabled: true,
    });
    assert.deepEqual(centreOfBox(pick.box), { x: 242, y: 457 });
  });

  void it("is none when the OK text is absent (a Cancel-only prompt is not tapped)", () => {
    const cancelOnly = hierarchy(
      node(EDIT, { password: true, bounds: "[46,367][274,415]" }),
      node(VIEW, { clickable: true, bounds: "[122,433][210,481]" }),
      node(TEXT, { text: "Cancel", bounds: "[148,448][194,467]" }),
    );
    assert.deepEqual(promptSubmit(cancelOnly, 415), { kind: "none" });
  });

  void it("is ambiguous when two OK texts sit below the field", () => {
    const twice = hierarchy(
      node(EDIT, { password: true, bounds: "[46,367][274,415]" }),
      node(VIEW, { clickable: true, bounds: "[210,433][274,481]" }),
      node(TEXT, { text: "OK", bounds: "[236,448][258,467]" }),
      node(VIEW, { clickable: true, bounds: "[210,490][274,538]" }),
      node(TEXT, { text: "OK", bounds: "[236,505][258,524]" }),
    );
    assert.deepEqual(promptSubmit(twice, 415), { kind: "ambiguous", count: 2 });
  });

  void it("ignores an OK text above the field", () => {
    assert.deepEqual(promptSubmit(prompt, 500), { kind: "none" });
  });
});

void describe("protect: the cache copies of the print", () => {
  const copy = (name: string, encryptKey: boolean, pdfMagic = true, sentinel = true): CopyFacts => ({
    name,
    size: 714,
    head8: "%PDF-1.5",
    encryptKey,
    pdfMagic,
    sentinel,
  });

  void it("counts a PDF without /Encrypt as a leaked copy, whether or not the sentinel is found", () => {
    const leaked = leakedCopies([copy("out-1.pdf", false), copy("out-2.pdf", false, true, false)]);
    assert.deepEqual(
      leaked.map((c) => c.name),
      ["out-1.pdf", "out-2.pdf"],
    );
  });

  void it("does not count an encrypted copy, nor a file that is not a PDF", () => {
    assert.deepEqual(leakedCopies([copy("out-3.pdf", true), copy("out-4.pdf", false, false, false)]), []);
  });

  void it("describes a copy by name, size, /Encrypt and sentinel only", () => {
    assert.equal(
      describeCopy(copy("out-5.pdf", false)),
      "out-5.pdf (714 bytes, literal /Encrypt not found, sentinel found)",
    );
  });

  void it("matches only out-* names with an extension", () => {
    assert.equal(OUT_NAME.test("out-100213860858.pdf"), true);
    assert.equal(OUT_NAME.test("out-1.pdf.tmp/x"), false);
    assert.equal(OUT_NAME.test("p3af-1-leak-001-plain.pdf"), false);
    assert.equal(OUT_NAME.test("out-abc.pdf"), false);
  });

  void it("removes only out-* names and refuses anything else, before any removal", () => {
    assert.deepEqual(removableOutNames(["out-7.pdf"]), ["out-7.pdf"]);
    assert.throws(() => removableOutNames(["out-7.pdf", "../files.db"]), /refusing to remove/);
    assert.throws(() => removableOutNames(["cache.db"]), /refusing to remove/);
  });
});
