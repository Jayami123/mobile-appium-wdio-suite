import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { byText, nodeName, parseNodes, selectorFor, visibleNames } from "./nodes.js";

/** Trimmed from the spike dump 009-sp7-p1-home.xml (run 47050922498, artifact p3-probe-af-47050922498): the Welcome screen. */
const WELCOME = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy index="0" class="hierarchy" rotation="0" width="320" height="640">
  <android.widget.FrameLayout index="0" package="com.chethan616.clearpdf" class="android.widget.FrameLayout" text="" content-desc="" clickable="false" bounds="[0,0][320,640]">
    <android.view.View index="0" package="com.chethan616.clearpdf" class="android.view.View" text="" content-desc="Artefact mascot, done" clickable="false" bounds="[175,384][277,486]" />
    <android.view.View index="1" package="com.chethan616.clearpdf" class="android.view.View" text="" content-desc="" clickable="true" bounds="[240,22][306,70]">
      <android.widget.TextView index="0" package="com.chethan616.clearpdf" class="android.widget.TextView" text="Skip" content-desc="" clickable="false" bounds="[258,37][288,56]" />
    </android.view.View>
    <android.widget.TextView index="2" package="com.chethan616.clearpdf" class="android.widget.TextView" text="Say &quot;hi&quot; &amp; go" content-desc="" clickable="false" bounds="[1,1][2,2]" />
  </android.widget.FrameLayout>
</hierarchy>`;

void describe("page source nodes", () => {
  void it("reads text, description, clickability and bounds", () => {
    const nodes = parseNodes(WELCOME);
    const skip = nodes.find((n) => n.text === "Skip");
    assert.ok(skip);
    assert.equal(skip.cls, "android.widget.TextView");
    assert.equal(skip.clickable, false);
    assert.equal(skip.bounds, "[258,37][288,56]");
    assert.equal(nodes.filter((n) => n.clickable).length, 1);
  });

  void it("lists accessible names in order and skips blank ones", () => {
    assert.deepEqual(visibleNames(WELCOME), ["Artefact mascot, done", "Skip", 'Say "hi" & go']);
    assert.equal(nodeName({ cls: "x", text: " ", desc: "", id: "", pkg: "", clickable: false, bounds: "" }), "");
  });

  void it("builds exact selectors and escapes quotes", () => {
    const nodes = parseNodes(WELCOME);
    assert.equal(selectorFor(nodes.find((n) => n.text === "Skip") ?? fail()), 'android=new UiSelector().text("Skip")');
    assert.equal(
      selectorFor(nodes.find((n) => n.desc.startsWith("Artefact")) ?? fail()),
      'android=new UiSelector().description("Artefact mascot, done")',
    );
    assert.equal(byText('a"b'), 'android=new UiSelector().text("a\\"b")');
  });
});

function fail(): never {
  throw new Error("node not found");
}
