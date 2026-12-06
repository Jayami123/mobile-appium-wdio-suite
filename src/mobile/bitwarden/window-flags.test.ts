import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { allSecure, appWindows } from "./window-flags.js";

const DUMP = `  Window #0 Window{1a2b u0 com.android.systemui.ImageWallpaper}:
    mAttrs=WM.LayoutParams{(0,0)(fillxfill) ty=WALLPAPER fl=NOT_FOCUSABLE LAYOUT_IN_SCREEN}
  Window #2 Window{c3d4 u0 com.x8bit.bitwarden/com.x8bit.bitwarden.MainActivity}:
    mAttrs=WM.LayoutParams{(0,0)(fillxfill) sim={adjust=resize} ty=BASE_APPLICATION fmt=TRANSLUCENT wanim=0x1 fl=ALT_FOCUSABLE_IM SECURE LAYOUT_INSET_DECOR DRAWS_SYSTEM_BAR_BACKGROUNDS}
  Window #3 Window{e5f6 u0 com.x8bit.bitwarden.other/x.Y}:
    mAttrs=WM.LayoutParams{ty=BASE_APPLICATION fl=ALT_FOCUSABLE_IM}
`;

void describe("window-flags", () => {
  void it("finds the app's window and its SECURE flag, and ignores other packages", () => {
    const windows = appWindows(DUMP, "com.x8bit.bitwarden");
    assert.equal(windows.length, 1);
    assert.equal(windows[0]?.secure, true);
    assert.equal(allSecure(windows), true);
  });
  void it("is not secure without the flag, without a fl= line, or with no window", () => {
    assert.equal(allSecure(appWindows(DUMP.replace(" SECURE", ""), "com.x8bit.bitwarden")), false);
    assert.equal(
      allSecure(appWindows(DUMP.replace(/fl=ALT_FOCUSABLE_IM SECURE[^}]*/, ""), "com.x8bit.bitwarden")),
      false,
    );
    assert.equal(allSecure(appWindows("", "com.x8bit.bitwarden")), false);
  });
});
