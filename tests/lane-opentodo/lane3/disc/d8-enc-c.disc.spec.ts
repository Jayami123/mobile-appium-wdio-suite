import { closeKit, openKit, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { discNote } from "./support.js";
import { runEncVariant } from "./enc-variant.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-g, probe d8 (encrypted
 * account investigation). The owner: V3 a 20-character passphrase (the rule is 12 per the upstream constant, so 20 separates a
 * length rule from a fault that appears at any length). V4 a 32-character passphrase runs only when V3 did not reach the
 * acknowledgement (a second try on the same account is not made once the account is encrypted). Nothing is a verdict here.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d8 encrypted account, owner", () => {
  it("V3: a 20-character passphrase, keyboard shown before Next", async () => {
    const ok = await runEncVariant(kit, {
      name: "d8-v3-len20",
      role: "owner",
      length: 20,
      keyboardHidden: false,
    });
    discNote(kit, "d8 V3 acknowledgement reached", String(ok));
    if (ok) {
      discNote(kit, "d8 V4 not run", "the acknowledgement was reached with V3, so the account is not tried again");
      return;
    }
    const ok4 = await runEncVariant(kit, {
      name: "d8-v4-len32",
      role: "owner",
      length: 32,
      keyboardHidden: false,
    });
    discNote(kit, "d8 V4 acknowledgement reached", String(ok4));
  });
});
