import { Discovery } from "./common.js";
import { openFormats } from "./open-formats.js";

/** Discovery D2 (temporary): XLSX and PPTX positive controls and hostile variants through the picker. */
describe("P3-AF discovery d2 (xlsx, pptx)", () => {
  it("records", async () => {
    const d = new Discovery("d2");
    await d.probe("boot", async () => d.boot());
    await openFormats(d, ["xlsx", "pptx"]);
  });
});
