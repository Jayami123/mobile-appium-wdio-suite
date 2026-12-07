import { closeKit, openKit, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { discNote } from "./support.js";
import { runEncVariant } from "./enc-variant.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-f, probe d8 (encrypted
 * account investigation). memberB: V2 a 23-character passphrase with the keyboard HIDDEN before Next (tests whether an IME
 * overlay or the keyboard state is what covers the control). Nothing is a verdict here.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d8 encrypted account, memberB", () => {
  it("V2: a 23-character passphrase, keyboard hidden before Next", async () => {
    const ok = await runEncVariant(kit, {
      name: "d8-v2-len23-kbd-hidden",
      role: "memberB",
      length: 23,
      keyboardHidden: true,
    });
    discNote(kit, "d8 V2 acknowledgement reached", String(ok));
  });
});
