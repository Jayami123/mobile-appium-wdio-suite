/**
 * UiAutomator2 cannot read the screen while the app's main thread is busy. It gives up after a fixed 10 s with this
 * message (run 47405274481, artifact p3-ex-smoke-47405274481, elementx/smoke.log). It means "not ready yet", nothing else.
 */
const NOT_READY = "waiting for the root AccessibilityNodeInfo in the active window";

/** True only for the UiAutomator2 root-node error, also when it is wrapped as the cause of another error. */
export function isNotReadyError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current.message.includes(NOT_READY)) return true;
    current = current.cause;
  }
  return false;
}
