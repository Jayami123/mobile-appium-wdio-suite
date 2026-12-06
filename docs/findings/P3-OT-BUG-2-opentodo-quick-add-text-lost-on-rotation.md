# P3-OT-BUG-2: OpenTodo loses the quick-add text on rotation

- **Label:** SUSPECTED PRODUCT BUG (deterministic; awaiting the owner's ruling, stop S1).
- **Case:** `P3-OT-STATE-001`, red in every run. No pass is claimed.
- **Version:** OpenTodo Android v1.11.0, the official release APK pinned in `apps/pins.json`, unmodified.
- **Not reported upstream.**

## What happens

The add dialog ("Add a task") is opened and a title is typed with `setValue`; the field reads the title back. The display is then rotated to
landscape with `settings put system user_rotation 1` (auto-rotate off). The dialog is still open, but its field is empty: the hint "Add a task…"
shows and `text=""`. The manifest says MainActivity handles `orientation|screenSize|...` itself, so the activity is not recreated and the text is
expected to stay (plan v2 case P3-OT-STATE-001).

The same result in discovery run 47615556303 (dump `014-after-rotate`), counted run 47616476964 (dump `027-after-rotation`) and counted run 47617296948. Rotation is restored in the case cleanup.

## What is not known

Whether the page reflows on a resize event and rebuilds the dialog's field, or the WebView drops the value when the IME resizes. The run did not
separate the two. The oracle is the field's text before and after.

## Open question for the owner

`expectedDefect()` is not added (stop S1). Options: (a) add `expectedDefect` for P3-OT-BUG-2 with this evidence; (b) keep the case red;
(c) mark it PARTIAL "blocked by P3-OT-BUG-2".
