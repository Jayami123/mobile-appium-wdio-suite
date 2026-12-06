import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  nodeFlags,
  clickableNames,
  editFields,
  firstNameMatching,
  largestInnerNode,
  parseBounds,
} from "./probe-nodes.js";

const XML = `<hierarchy>
<android.widget.FrameLayout bounds="[0,0][320,640]" clickable="false" text="" content-desc="" package="p" resource-id="">
<android.view.View bounds="[0,0][320,60]" clickable="true" text="" content-desc="Back" package="p" resource-id=""/>
<android.widget.TextView bounds="[10,10][100,30]" clickable="true" text="Share" content-desc="" package="p" resource-id=""/>
<android.widget.TextView bounds="[10,70][100,90]" clickable="false" text="plain" content-desc="" package="p" resource-id=""/>
<android.widget.EditText bounds="[10,100][300,140]" clickable="true" text="" content-desc="" package="p" resource-id=""/>
<android.view.View bounds="[0,60][320,600]" clickable="false" text="" content-desc="" package="p" resource-id=""/>
</android.widget.FrameLayout></hierarchy>`;

void describe("probe nodes", () => {
  void it("lists clickable names, edit fields and the largest inner node", () => {
    assert.deepEqual(clickableNames(XML), ["Back", "Share"]);
    assert.equal(editFields(XML).length, 1);
    assert.equal(largestInnerNode(XML, 320 * 640)?.bounds, "[0,60][320,600]");
  });

  void it("parses bounds and finds a name by pattern", () => {
    assert.deepEqual(parseBounds("[1,2][3,4]"), { left: 1, top: 2, right: 3, bottom: 4 });
    assert.equal(parseBounds("nope"), undefined);
    assert.equal(firstNameMatching(["Back", "Edit PDF", "Edit"], /^edit/i), "Edit PDF");
    assert.equal(firstNameMatching(["Back"], /^edit/i), undefined);
  });
});

void describe("nodeFlags", () => {
  const xml = `<hierarchy><n text="Export as PDF" content-desc="" enabled="true" displayed="true" bounds="[0,0][1,1]"/>
    <n text="" content-desc="Save as" enabled="false" displayed="true" bounds="[0,0][1,1]"/></hierarchy>`;
  void it("reads enabled and displayed by text or description, and says undefined when absent", () => {
    assert.deepEqual(nodeFlags(xml, "Export as PDF"), { enabled: true, displayed: true });
    assert.deepEqual(nodeFlags(xml, "Save as"), { enabled: false, displayed: true });
    assert.equal(nodeFlags(xml, "Print"), undefined);
  });
});
