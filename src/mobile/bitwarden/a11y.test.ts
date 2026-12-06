import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { audit, interactiveNodes, parseDensity } from "./a11y.js";

const XML = `<?xml version='1.0' encoding='UTF-8'?><hierarchy index="0">
<android.widget.FrameLayout index="0" class="android.widget.FrameLayout" text="" resource-id="" clickable="false" bounds="[0,0][320,640]">
  <android.view.View index="0" class="android.view.View" text="" resource-id="FloatingOptionsItem" clickable="true" bounds="[192,84][304,132]">
    <android.view.View index="0" class="android.view.View" text="" content-desc="Lock" resource-id="" clickable="false" bounds="[192,84][304,132]" />
  </android.view.View>
  <android.view.View index="1" class="android.view.View" text="" resource-id="NoName" clickable="true" bounds="[0,0][100,100]" />
  <android.widget.Button index="2" class="android.widget.Button" text="" content-desc="Close" resource-id="CloseButton" clickable="true" bounds="[4,24][36,56]" />
</android.widget.FrameLayout></hierarchy>`;

void describe("a11y", () => {
  void it("takes the name from a descendant and finds a missing name and a small target", () => {
    const nodes = interactiveNodes(XML, 160);
    assert.equal(nodes.length, 3);
    const violations = audit(nodes);
    assert.deepEqual(
      violations.map((v) => [v.id, v.problem.split(" ")[0]]),
      [
        ["NoName", "no"],
        ["CloseButton", "touch"],
      ],
    );
  });
  void it("scales bounds by the density: the same 32 px button is 16 dp at 320 dpi and 32 dp at 160", () => {
    const small = interactiveNodes(XML, 320).find((n) => n.id === "CloseButton");
    assert.equal(small?.widthDp, 16);
    assert.equal(interactiveNodes(XML, 160).find((n) => n.id === "CloseButton")?.widthDp, 32);
  });
  void it("refuses a bad density and reads wm density with the override first", () => {
    assert.throws(() => interactiveNodes(XML, 0), /positive/);
    assert.equal(parseDensity("Physical density: 420\nOverride density: 320"), 320);
    assert.equal(parseDensity("Physical density: 420"), 420);
    assert.throws(() => parseDensity("nothing"), /no density/);
  });
});
