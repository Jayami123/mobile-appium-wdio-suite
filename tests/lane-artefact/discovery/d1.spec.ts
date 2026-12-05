import { Discovery } from "./common.js";
import { openFormats } from "./open-formats.js";

/** Discovery D1 (temporary): PDF and DOCX positive controls and hostile variants through the picker. */
describe("P3-AF discovery d1 (pdf, docx)", () => {
  it("records", async () => {
    const d = new Discovery("d1");
    await d.probe("boot", async () => d.boot());
    await openFormats(d, ["pdf", "docx"]);
  });
});
