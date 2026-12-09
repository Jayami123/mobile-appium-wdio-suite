import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { alertAccept, alertButtonLabel, normaliseQuotes } from "./alert.js";

/** The accept button as the recorded dump prints it (CI run 47756715038, sync-002 a-save-alert.xml): no label of its own. */
const RECORDED = [
  `<android.view.View class="android.view.View" text="" resource-id="AcceptAlertButton" clickable="true" bounds="[237,357][296,405]">`,
  `<android.view.View class="android.view.View" text="" content-desc="Okay" clickable="false" bounds="[237,357][296,405]" />`,
  `<android.widget.Button class="android.widget.Button" text="" clickable="false" bounds="[237,357][296,405]" />`,
].join("\n");

void describe("alertAccept", () => {
  void it("takes the label from the non-clickable node at the button's bounds, as the recorded dump has it", () => {
    assert.deepEqual(alertAccept(RECORDED), { label: "Okay", bounds: "[237,357][296,405]" });
  });

  void it("uses the button's own content-desc or text when it carries one", () => {
    assert.equal(
      alertButtonLabel(`<b resource-id="AcceptAlertButton" content-desc="Okay" clickable="true" />`),
      "Okay",
    );
    assert.equal(alertButtonLabel(`<b resource-id="AcceptAlertButton" text="Close" clickable="true" />`), "Close");
  });

  void it("does not borrow a label from a node at other bounds", () => {
    const xml = `<b resource-id="AcceptAlertButton" clickable="true" bounds="[1,1][2,2]" /><c content-desc="Other" bounds="[9,9][10,10]" />`;
    assert.deepEqual(alertAccept(xml), { label: undefined, bounds: "[1,1][2,2]" });
  });

  void it("is undefined when the page has no accept button", () => {
    assert.equal(alertAccept(`<a resource-id="AlertPopup" />`), undefined);
    assert.equal(alertButtonLabel(`<a resource-id="AlertPopup" />`), undefined);
  });
});

void describe("normaliseQuotes", () => {
  void it("folds typographic apostrophes so the refusal text matches either way", () => {
    assert.equal(normaliseQuotes("Cipher doesn’t exist"), "Cipher doesn't exist");
    assert.equal(normaliseQuotes("Cipher doesn't exist"), "Cipher doesn't exist");
  });
});
