/**
 * OpenTodo v1.11.0 selectors for the lane 1 cases, added without touching screens.ts. Evidence: run 47572533923,
 * artifact p3-ot-l1-discovery-47572533923, opentodo/run/009-task-list-after-sign-in.xml (task rows: a ToggleButton "Complete
 * task" followed by a Button named by the task title; bottom bar Button "Add task") and 011-add-task-open.xml (the dialog
 * "Add a task" with an EditText, a Close button and a submit Button "Add task"). The WebView exposes no resource ids.
 * Every selector is scoped to its container, because the page keeps the old screen's nodes in the tree after an overlay.
 */
const DIALOG = '//android.app.Dialog[@text="Add a task"]';

/** Titles and names made by this suite use [a-z0-9-] only; anything else is refused instead of escaped. */
function plain(text: string): string {
  if (!/^[A-Za-z0-9 ._-]+$/.test(text)) throw new Error("selector text outside [A-Za-z0-9 ._-]");
  return text;
}

export const OTX = {
  /** The bottom bar button that opens the dialog (009: Button "Add task" at the bottom right). */
  addTaskOpen: 'android=new UiSelector().className("android.widget.Button").text("Add task")',
  dialog: DIALOG,
  dialogInput: `${DIALOG}//android.widget.EditText`,
  dialogSubmit: `${DIALOG}//android.widget.Button[@text="Add task"]`,
  dialogClose: `${DIALOG}//android.widget.Button[@text="Close"]`,
  /** A task row's title button (009). */
  task: (title: string): string => `//android.widget.Button[@text="${plain(title)}"]`,
  /** The row's completion toggle: the ToggleButton that precedes the title button (009). */
  taskToggle: (title: string): string =>
    `//android.widget.Button[@text="${plain(title)}"]/preceding-sibling::android.widget.ToggleButton[1]`,
  /** The bottom bar's destination buttons, scoped to the "Primary destinations" group (009). */
  destination: (name: "Inbox" | "Today" | "Upcoming" | "Search"): string =>
    `//android.view.View[@text="Primary destinations"]//android.widget.Button[@text="${name}"]`,
  /** Text anywhere in the page, for a label that must be located by its words. */
  textContains: (text: string): string => `android=new UiSelector().textContains("${plain(text)}")`,
  /** The platform AlertDialog's positive button, used by "Change server" (MainActivity.kt:723). */
  alertPositive: 'android=new UiSelector().resourceId("android:id/button1")',
} as const;
