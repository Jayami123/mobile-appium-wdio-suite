import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { FIXTURE_NAME } from "../../fixtures/artefact-pdf.js";
import { AF, AF_HANDLERS, DOCUMENTS_UI, VIEWER_PAGE_COUNT, VIEWER_TITLE } from "./screens.js";

void describe("artefact screens", () => {
  void it("uses exact text or description selectors only", () => {
    for (const selector of Object.values(AF))
      assert.match(selector, /^android=new UiSelector\(\)\.(text|description)\(".+"\)$/);
    assert.ok(AF.fixture.includes(FIXTURE_NAME));
    assert.equal(VIEWER_TITLE, "artefact-smoke-fixture");
    assert.equal(VIEWER_PAGE_COUNT, "Page 1 of 1");
    assert.equal(DOCUMENTS_UI, "com.android.documentsui");
  });

  void it("keeps the permission deny and the welcome skip as optional handlers", () => {
    assert.deepEqual(
      AF_HANDLERS.map((h) => h.id),
      ["system-permission", "af-welcome-skip"],
    );
  });
});
