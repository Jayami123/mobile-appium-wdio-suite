# P3-OT-BUG-2: OpenTodo loses the quick-add text on rotation

- **Label:** PRODUCT BUG, under `expectDefect` in `P3-OT-STATE-001` (deterministic).
- **Not reported upstream.**
- **Version:** OpenTodo Android v1.11.0, the official release APK pinned in `apps/pins.json`, unmodified.
- **Runs:** 47615556303 (discovery, dump `014-after-rotate`), 47616476964 (`027-after-rotation`), 47617296948, 47618080559.

## What happens

The add dialog is opened and a title is typed; the field reads it back. The display is rotated to landscape (`user_rotation 1`, auto-rotate off).
The dialog stays open, no crash, no 5xx, but the field is empty (hint shown, `text=""`). Those guards are asserted outside the wrapper.

## Code path (pinned source v1.11.0, unchanged on upstream main)

MainActivity handles `orientation|screenSize` itself, so the activity is not recreated. The loss is in the web page:

- `web/src/ui/overlay/Popover.tsx` uses `useWide()` with `(min-width: 40rem)`. Below 640 CSS px it renders a bottom sheet, from 640 px a docked popover.
  The two modes are different `createPortal` trees.
- Rotation takes the display from 320 to 640 CSS px, crossing the breakpoint, so the tree remounts.
- `QuickAdd` keeps the title in local state, `useState(initialValue ?? '')`, which is lost when the tree remounts.

The same files (`Popover.tsx`, `stack.ts`, `QuickAddSheet.tsx`, `QuickAdd.tsx`) were compared between v1.11.0 and upstream main: the logic is unchanged.

## Test

`expectDefect` keeps the case green while the text equality fails, and fails with `NO LONGER FAILS` once the text survives (unit test: `expected-defect.test.ts`).
