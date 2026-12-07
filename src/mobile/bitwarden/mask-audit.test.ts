import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { auditMask, maskHolds, nodeAttributes } from "./mask-audit.js";

const SECRET = "p3bw-run1-login001-pw";

const PAGE = `<?xml version="1.0"?>
<hierarchy>
<android.widget.FrameLayout text="" content-desc="" password="false">
<android.widget.EditText text="••••••••" content-desc="" password="true" hint="" />
<android.view.View text="" content-desc="Master password" password="false" />
<android.widget.TextView text="Unlock" content-desc="" password="false" />
</android.widget.FrameLayout>
</hierarchy>`;

void describe("nodeAttributes", () => {
  void it("reads every element start tag and unescapes attribute values", () => {
    const nodes = nodeAttributes(`<a text="x &amp; &quot;y&quot;" /><b content-desc="&lt;z&gt;" />`);
    assert.equal(nodes.length, 2);
    assert.equal(nodes[0]?.["text"], 'x & "y"');
    assert.equal(nodes[1]?.["content-desc"], "<z>");
  });
});

void describe("auditMask", () => {
  void it("holds on a masked page with fixed-length bullets and no secret text", () => {
    const audit = auditMask(PAGE, SECRET);
    assert.equal(audit.nodes, 4);
    assert.equal(audit.passwordNodes, 1);
    assert.equal(maskHolds(audit), true);
  });

  void it("reports a secret in text, content-desc and hint separately", () => {
    const leaking = `<a text="${SECRET}" /><b content-desc="label ${SECRET}" /><c hint="${SECRET}" />`;
    const audit = auditMask(leaking, SECRET);
    assert.equal(audit.textHits, 1);
    assert.equal(audit.contentDescHits, 1);
    assert.equal(audit.hintHits, 1);
    assert.equal(maskHolds(audit), false);
  });

  void it("reports a mask whose length equals the secret's length", () => {
    const bullets = "•".repeat(SECRET.length);
    const audit = auditMask(`<a text="${bullets}" password="true" />`, SECRET);
    assert.equal(audit.lengthHits, 1);
    assert.equal(maskHolds(audit), false);
  });

  void it("counts the revealed control as a text hit, which proves the audit sees the secret", () => {
    const audit = auditMask(`<a text="${SECRET}" password="false" />`, SECRET);
    assert.equal(audit.textHits, 1);
  });

  void it("refuses an empty secret", () => {
    assert.throws(() => auditMask(PAGE, ""), /secret is empty/);
  });
});
