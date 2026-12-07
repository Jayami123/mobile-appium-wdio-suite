import { closeKit, openKit, type Kit } from "../../../../src/mobile/opentodo/kit.js";
import { discNote } from "./support.js";
import { runEncVariant } from "./enc-variant.js";

/**
 * TEMPORARY discovery (remove before the PR is marked ready). OpenTodo lane 3, job p3-ot-l3-disc-d, probe d8 (encrypted
 * account investigation, the parked MASVS-002 setup). memberA: V0 a passphrase of 11 characters (below the documented 12
 * minimum: expected to be refused before any key work; observed for 20 s only), then V1 a passphrase of 23 characters with the
 * keyboard shown when Next is tapped. Question: can the encrypted account be created through the UI on this image. Nothing is
 * a verdict here.
 */
let kit: Kit;

before(async () => {
  kit = await openKit();
});

after(async () => {
  await closeKit(kit);
});

describe("DISC d8 encrypted account, memberA", () => {
  it("V0: an 11-character passphrase, refused before key work (observed 20 s)", async () => {
    const ok = await runEncVariant(kit, {
      name: "d8-v0-len11",
      role: "memberA",
      length: 11,
      keyboardHidden: false,
      observeMs: 20_000,
    });
    discNote(kit, "d8 V0 acknowledgement reached", String(ok));
  });

  it("V1: a 23-character passphrase, keyboard shown before Next", async () => {
    const ok = await runEncVariant(kit, {
      name: "d8-v1-len23-kbd-shown",
      role: "memberA",
      length: 23,
      keyboardHidden: false,
    });
    discNote(kit, "d8 V1 acknowledgement reached", String(ok));
  });
});
