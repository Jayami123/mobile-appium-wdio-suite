import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  buildJsFormPdf,
  ENGINE_MAX_SCRIPT_BYTES,
  JS_BOMBS,
  JS_BUTTON_RECT,
  paddedScript,
  REGEX_SCRIPT,
} from "./artefact-js.js";

/** Reads the /JS literal back and undoes the escaping, so the round trip is checked and not only the bytes. */
function jsValue(text: string): string | undefined {
  const m = /\/JS \(((?:\\.|[^\\)])*)\)/.exec(text);
  return m?.[1]?.replace(/\\(.)/g, "$1");
}

void describe("buildJsFormPdf", () => {
  const script = "app.alert('hi (there)');";
  const text = buildJsFormPdf(script).toString("latin1");

  void it("has a header, an end marker and an AcroForm", () => {
    assert.ok(text.startsWith("%PDF-1.4\n"));
    assert.ok(text.endsWith("%%EOF\n"));
    assert.ok(text.includes("/AcroForm << /Fields [6 0 R] >>"));
  });

  void it("makes one push button whose mouse-up action carries the script", () => {
    assert.ok(text.includes("/FT /Btn /Ff 65536"));
    assert.ok(text.includes("/AA << /U << /S /JavaScript /JS "));
    assert.equal(jsValue(text), script);
  });

  void it("puts the button rect in the MediaBox", () => {
    const [x1, y1, x2, y2] = JS_BUTTON_RECT;
    assert.ok(x1 >= 0 && y1 >= 0 && x2 <= 612 && y2 <= 792);
    assert.ok(text.includes(`/Rect [${String(x1)} ${String(y1)} ${String(x2)} ${String(y2)}]`));
  });

  void it("has xref offsets that point at each object header", () => {
    const xrefAt = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    const lines = text.slice(xrefAt).split("\n");
    assert.equal(lines[0], "xref");
    const count = Number(/^0 (\d+)$/.exec(lines[1] ?? "")?.[1]);
    assert.equal(count, 7);
    for (let n = 1; n < count; n++) {
      const offset = Number((lines[2 + n] ?? "").slice(0, 10));
      assert.equal(text.slice(offset, offset + `${String(n)} 0 obj`.length), `${String(n)} 0 obj`);
    }
  });

  void it("escapes parentheses and backslashes in the script", () => {
    const tricky = "var s = '\\(x)';";
    assert.equal(jsValue(buildJsFormPdf(tricky).toString("latin1")), tricky);
  });

  void it("refuses a script outside printable ASCII", () => {
    assert.throws(() => buildJsFormPdf("app.alert('é');"), /printable ASCII/);
  });
});

void describe("JS bombs", () => {
  void it("has the five variants in the case order", () => {
    assert.deepEqual(
      JS_BOMBS.map((b) => b.id),
      ["a", "b", "c", "d", "e"],
    );
  });

  void it("builds every variant into a form whose script reads back exactly", () => {
    for (const bomb of JS_BOMBS) {
      const text = buildJsFormPdf(bomb.script).toString("latin1");
      assert.equal(jsValue(text), bomb.script, `variant ${bomb.id}`);
    }
  });

  void it("keeps (d) just under the engine cap", () => {
    const d = JS_BOMBS.find((b) => b.id === "d");
    assert.ok(d);
    assert.equal(d.script.length, 250 * 1024);
    assert.ok(d.script.length < ENGINE_MAX_SCRIPT_BYTES);
    assert.ok(ENGINE_MAX_SCRIPT_BYTES - d.script.length < 16 * 1024);
  });

  void it("refuses a padding request too short for its literal", () => {
    assert.throws(() => paddedScript(4), /too short/);
  });

  void it("keeps the regex variant free of the bracket-depth trigger", () => {
    // the engine refuses nesting deeper than 64 brackets; the variants must reach the run, not be refused early
    let depth = 0;
    let max = 0;
    for (const ch of REGEX_SCRIPT) {
      if ("([{".includes(ch)) depth++;
      if (")]}".includes(ch)) depth--;
      max = Math.max(max, depth);
    }
    assert.ok(max < 64);
  });
});
