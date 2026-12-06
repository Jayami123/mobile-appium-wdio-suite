import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { DeviceState, parseSetting, RestoreError, restoreCommand } from "./device-state.js";

/** A fake `settings` store. `stuck` keys ignore writes, as a device that refuses the change would. */
function fakeSettings(initial: Record<string, string>, stuck: string[] = []) {
  const store = new Map(Object.entries(initial));
  const log: string[] = [];
  const sh = (command: string): Promise<string> => {
    log.push(command);
    const get = /^settings get system (\w+)$/.exec(command);
    if (get?.[1] !== undefined) return Promise.resolve(store.get(get[1]) ?? "null");
    const put = /^settings put system (\w+) (\S+)$/.exec(command);
    if (put?.[1] !== undefined && put[2] !== undefined && !stuck.includes(put[1])) store.set(put[1], put[2]);
    const del = /^settings delete system (\w+)$/.exec(command);
    if (del?.[1] !== undefined && !stuck.includes(del[1])) store.delete(del[1]);
    return Promise.resolve("");
  };
  return { sh, store, log };
}

void describe("device state", () => {
  void it("parses unset values", () => {
    assert.equal(parseSetting("null\n"), undefined);
    assert.equal(parseSetting("1.0\n"), "1.0");
    assert.equal(restoreCommand({ key: "font_scale", initial: undefined }), "settings delete system font_scale");
    assert.equal(restoreCommand({ key: "font_scale", initial: "1.0" }), "settings put system font_scale 1.0");
  });

  void it("rotates, sets the font scale, and restores both to what they were", async () => {
    const device = fakeSettings({ accelerometer_rotation: "1", user_rotation: "0" });
    const state = new DeviceState(device.sh);
    await state.rotate(true);
    await state.setFontScale(2);
    assert.equal(device.store.get("user_rotation"), "1");
    assert.equal(device.store.get("font_scale"), "2");
    await state.restoreAll();
    assert.equal(device.store.get("accelerometer_rotation"), "1");
    assert.equal(device.store.get("user_rotation"), "0");
    assert.equal(device.store.has("font_scale"), false);
  });

  void it("remembers the first value only, so a second change does not overwrite the original", async () => {
    const device = fakeSettings({ user_rotation: "0" });
    const state = new DeviceState(device.sh);
    await state.rotate(true);
    await state.rotate(false);
    await state.rotate(true);
    await state.restoreAll();
    assert.equal(device.store.get("user_rotation"), "0");
  });

  void it("throws a labelled error when a setting does not come back", async () => {
    const device = fakeSettings({ font_scale: "1.0" }, []);
    const state = new DeviceState(device.sh);
    await state.setFontScale(2);
    const stuck = fakeSettings({ font_scale: "1.0" });
    const refusing = new DeviceState((c) =>
      c.startsWith("settings put system font_scale 1.0") ? Promise.resolve("") : stuck.sh(c),
    );
    await refusing.setFontScale(2);
    await assert.rejects(
      refusing.restoreAll(),
      (e: unknown) => e instanceof RestoreError && /^RESTORE FAILED: font_scale is 2, was 1\.0/.test(e.message),
    );
  });

  void it("refuses a font scale that is out of range and a value outside the safe set", async () => {
    const state = new DeviceState(fakeSettings({}).sh);
    await assert.rejects(state.setFontScale(9));
    await assert.rejects(state.setFontScale(Number.NaN));
  });

  void it("accepts font_scale 1.0 after a delete of an unset value (settings get answers 1.0, run 47637318033), and only for that key", async () => {
    const store = new Map<string, string>();
    let deleted = false;
    const sh = (c: string): Promise<string> => {
      const get = /^settings get system (\w+)$/.exec(c);
      if (get?.[1] !== undefined)
        return Promise.resolve(get[1] === "font_scale" && deleted ? "1.0" : (store.get(get[1]) ?? "null"));
      const put = /^settings put system (\w+) (\S+)$/.exec(c);
      if (put?.[1] !== undefined && put[2] !== undefined) store.set(put[1], put[2]);
      const del = /^settings delete system (\w+)$/.exec(c);
      if (del?.[1] !== undefined) {
        store.delete(del[1]);
        deleted = true;
      }
      return Promise.resolve("");
    };
    const state = new DeviceState(sh);
    await state.setFontScale(2);
    await state.restoreAll();
    assert.equal(store.has("font_scale"), false);
  });
});
