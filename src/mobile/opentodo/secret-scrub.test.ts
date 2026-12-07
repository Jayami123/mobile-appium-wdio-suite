import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { exitStatusOnly, generatePin, leaks, maskCommand, scrubSource, scrubText } from "./secret-scrub.js";

void describe("secret scrubbing", () => {
  void it("makes 6-digit PINs only", () => {
    for (let i = 0; i < 50; i += 1) {
      const pin = generatePin();
      assert.match(pin, /^[1-9][0-9]{5}$/);
    }
  });

  void it("writes a mask command and refuses an empty or multi-line value", () => {
    assert.equal(maskCommand("123456"), "::add-mask::123456\n");
    assert.throws(() => maskCommand(""), /empty/);
    assert.throws(() => maskCommand("12\n34"), /line break/);
  });

  void it("wraps a command so only its exit status is printed", () => {
    assert.equal(
      exitStatusOnly("locksettings verify --old 123456"),
      "locksettings verify --old 123456 >/dev/null 2>&1; echo $?",
    );
  });

  void it("replaces every occurrence of a secret, and ignores secrets too short to be specific", () => {
    const text = "pin 482913 said 'Pin set to 482913', flag 12";
    assert.equal(scrubText(text, ["482913", "12"]), "pin [REDACTED] said 'Pin set to [REDACTED]', flag 12");
  });

  void it("scrubs a passphrase that appears inside a longer string, longest secret first", () => {
    const pass = "abcd-EFGH_1234-xyz";
    const text = `value=${pass};partial=abcd`;
    assert.equal(scrubText(text, ["abcd", pass]), "value=[REDACTED];partial=[REDACTED]");
  });

  void it("clears the value of password nodes and scrubs the secrets from a page source", () => {
    const source =
      '<node text="New passphrase"/><android.widget.EditText password="true" text="p3ot-secret-value" x="1"/>';
    const out = scrubSource(source, ["p3ot-secret-value"]);
    assert.ok(!out.includes("p3ot-secret-value"));
    assert.ok(out.includes('password="true" text="" x="1"'));
    assert.ok(out.includes('text="New passphrase"'));
  });

  void it("detects a leak of a secret in a text", () => {
    assert.equal(leaks("Pin set to '7873'", ["7873"]), true);
    assert.equal(leaks("nothing here", ["482913"]), false);
  });
});
