import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { hasContent, isBlank, snapshotRegion } from "./recents.js";

const SOURCE = `<View resource-id="com.android.launcher3:id/icon" bounds="[136,28][184,76]" />
<View index="1" resource-id="com.android.launcher3:id/snapshot" class="android.view.View" bounds="[66,92][254,468]" />`;

void describe("recents", () => {
  void it("reads the thumbnail region as fractions of the screen", () => {
    const r = snapshotRegion(SOURCE, 320, 640);
    assert.ok(r !== undefined);
    assert.equal(r.left, 66 / 320);
    assert.equal(r.bottom, 468 / 640);
  });
  void it("gives no region when the node is missing or the screen size is wrong", () => {
    assert.equal(snapshotRegion("<View />", 320, 640), undefined);
    assert.equal(snapshotRegion(SOURCE, 0, 640), undefined);
  });
  void it("classifies fail safe", () => {
    assert.equal(isBlank({ nonBackground: 0.0093 }), true);
    assert.equal(isBlank({ nonBackground: 0.3001 }), false);
    assert.equal(isBlank({ nonBackground: 0.2 }), false);
    assert.equal(isBlank({ nonBackground: Number.NaN }), false);
    assert.equal(hasContent({ nonBackground: 0.2 }), true);
    assert.equal(hasContent({ nonBackground: 0.001 }), false);
  });
});
