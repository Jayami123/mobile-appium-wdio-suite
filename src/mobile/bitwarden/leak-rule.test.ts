import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { exposesLength, nodeReports } from "./mask-audit.js";

/**
 * The LEAK-001 length rule, unit-tested with rows recorded in CI run 47753643445 (job p3-bw-l3-disc-a, notes and rows.json).
 * The rows are rebuilt as minimal page sources with the recorded text length, mask-only flag and password flag, so the rule
 * is checked against the recorded results and not against a made-up example. No real secret appears here: the values are
 * generated to the recorded lengths.
 */

const MASK = "•".repeat(8);

function bullets(n: number): string {
  return "•".repeat(n);
}

void describe("exposesLength (the LEAK-001 rule)", () => {
  void it("matches a mask-only text whose length is the secret's length", () => {
    assert.equal(exposesLength(bullets(32), 32), true);
  });

  void it("does not match a fixed eight-character mask against a longer secret", () => {
    assert.equal(exposesLength(MASK, 27), false);
  });

  void it("does not match text that is not only mask characters, even at the right length", () => {
    assert.equal(exposesLength("a".repeat(27), 27), false);
  });
});

void describe("nodeReports against the recorded rows", () => {
  void it("reproduces the recorded unlock node (index 18: EditText, password=false, length 32, mask-only, master length)", () => {
    // Filler nodes before it carry a label, as the unlock screen does; the recorded node is an EditText of 32 bullets.
    const xml = `<hierarchy><android.widget.TextView text="Master password" /><android.widget.EditText text="${bullets(32)}" password="false" /></hierarchy>`;
    const rows = nodeReports(xml, { master: "x".repeat(32) });
    const row = rows.find((r) => r.index === 2);
    assert.ok(row !== undefined);
    assert.equal(row.tag, "android.widget.EditText");
    assert.equal(row.password, false);
    assert.equal(row.textLength, 32);
    assert.equal(row.maskOnly, true);
    assert.deepEqual(row.hits, ["master:length"]);
    assert.equal(row.label, "Master password", "the label is the nearest visible text before the field");
  });

  void it("reproduces the recorded edit node with the item password's length (text length 27, mask-only)", () => {
    const xml = `<hierarchy><android.widget.TextView text="Password" /><android.widget.EditText text="${bullets(27)}" password="false" /></hierarchy>`;
    const rows = nodeReports(xml, { "item-pw": "y".repeat(27) });
    assert.deepEqual(rows.find((r) => r.index === 2)?.hits, ["item-pw:length"]);
  });

  void it("reproduces the recorded fixed mask (length 8) of the item view: no length hit for a longer secret", () => {
    const xml = `<hierarchy><android.widget.EditText text="${MASK}" password="false" /></hierarchy>`;
    const rows = nodeReports(xml, { "item-pw": "z".repeat(27) });
    assert.equal(rows.length, 1);
    assert.deepEqual(
      rows.map((r) => r.hits),
      [[]],
    );
    assert.deepEqual(
      rows.map((r) => r.maskOnly),
      [true],
    );
  });

  void it("never carries a secret value in a label", () => {
    const secret = "s".repeat(12);
    const xml = `<hierarchy><android.widget.TextView text="${secret}" /><android.widget.EditText text="${bullets(8)}" password="true" /></hierarchy>`;
    const rows = nodeReports(xml, { hidden: secret });
    assert.equal(rows[1]?.label, "", "a secret-bearing text must not become a label");
  });
});
