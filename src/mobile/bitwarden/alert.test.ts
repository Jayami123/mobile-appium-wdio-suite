import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { alertButtonLabel } from "./alert.js";

void describe("alertButtonLabel", () => {
  void it("reads the content-desc of the accept button from the same dump", () => {
    const xml = `<a resource-id="AlertTitleText" text="An error has occurred" /><b resource-id="AcceptAlertButton" content-desc="Okay" clickable="true" />`;
    assert.equal(alertButtonLabel(xml), "Okay");
  });

  void it("falls back to the text when the accept button has no content-desc", () => {
    assert.equal(alertButtonLabel(`<b resource-id="AcceptAlertButton" text="Close" />`), "Close");
  });

  void it("returns undefined when there is no accept button, or no label at all", () => {
    assert.equal(alertButtonLabel(`<a resource-id="AlertPopup" />`), undefined);
    assert.equal(alertButtonLabel(`<b resource-id="AcceptAlertButton" content-desc="" text="" />`), undefined);
  });
});
