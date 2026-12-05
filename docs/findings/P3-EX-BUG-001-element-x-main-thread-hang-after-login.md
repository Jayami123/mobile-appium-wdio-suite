# P3-EX-BUG-001: Element X hangs its main thread right after login

- **Label:** PRODUCT BUG (owner ruling).
- **Case:** `P3-EX-SMOKE-001`, blocked. No pass is claimed.
- **Version:** Element X Android v26.11.1, the official F-Droid x86_64 release APK pinned in `apps/pins.json`, unmodified.
- **Not reported upstream.** The draft is in [docs/upstream](../upstream/element-x-main-thread-hang-after-login.md).

## What happens

After "Continue" on the password screen, Synapse answers the login with 200. Within about a second the app stops
updating: the screen keeps the spinner on "Continue" and never reaches the notification prompt or Chats. Sync requests
keep being answered while the screen is stuck.

## Counted failures: 7 of 10

| Run                                                                                           | Server address after login     | Counted attempts | Failed |
| --------------------------------------------------------------------------------------------- | ------------------------------ | ---------------- | ------ |
| [47495517842](https://github.com/Jayami123/mobile-appium-wdio-suite/actions/runs/47495517842) | plain http on 8008 (see below) | 2 to 6           | 3      |
| [47547219586](https://github.com/Jayami123/mobile-appium-wdio-suite/actions/runs/47547219586) | https on 8448                  | 2 to 6           | 4      |

Attempt 1 of each run was the push that started it and is not counted. The first was a failure of the same kind; the
second stopped at `adb root` before the app was launched.

## Main thread

Captured with `debuggerd -j` in all four failures of run 47547219586, twice each. The frames are identical across the
four, and in each failure the thread's scheduler counters do not change between two dumps about 17 s apart. Excerpt,
build ids shortened; the full main thread is in [p3-ex-bug-001-main-thread-stack.txt](../evidence/p3-ex-bug-001-main-thread-stack.txt):

```text
"main" prio=5 tid=1 TimedWaiting
  at jdk.internal.misc.Unsafe.park(Native method)
  at java.util.concurrent.locks.LockSupport.parkNanos(LockSupport.java:252)
  at kotlinx.coroutines.AwaitKt.runBlockingK(r8-map-id-…:111)
  at io.element.android.libraries.push.impl.notifications.channels.DefaultNotificationChannels.<init>(r8-map-id-…:44)
  ... (dependency graph construction)
  at io.element.android.appnav.LoggedInAppScopeFlowNode.resolve(r8-map-id-…:44)
  ...
  at io.element.android.x.MainActivity$setupLockManagement$1$1$1.emit(r8-map-id-…:1236)
  ...
  at android.os.Looper.loop(Looper.java:294)
  at android.app.ActivityThread.main(ActivityThread.java:8177)
```

Also seen in each failure: UiAutomator2 gets no accessibility root, and `dumpsys activity top` reports
`Failure while dumping the activity: java.io.IOException: Timeout`.

## Source

- v26.11.1: [NotificationChannels.kt line 124](https://github.com/element-hq/element-x-android/blob/v26.11.1/libraries/push/impl/src/main/kotlin/io/element/android/libraries/push/impl/notifications/channels/NotificationChannels.kt#L124). The constructor of `DefaultNotificationChannels` calls
  `createNotificationChannels()`, which calls `runBlocking` to read the notification sound settings from the
  preferences store, and may write them once.
- Default branch `develop`, checked 2026-12-05 at `8ef7088`: the call is still there, at
  [line 125](https://github.com/element-hq/element-x-android/blob/8ef70888aeb5ca8eb94071ee3ce29490e4c494d7/libraries/push/impl/src/main/kotlin/io/element/android/libraries/push/impl/notifications/channels/NotificationChannels.kt#L125).
- Existing upstream report, searched 2026-12-05: none found for this hang. Looked at and not matching: issue
  [1188](https://github.com/element-hq/element-x-android/issues/1188) (open, stuck after an OIDC login, no stack) and
  issue [3380](https://github.com/element-hq/element-x-android/issues/3380) (closed, freeze when connecting to a server).

## Limits

- Seen only on the CI emulator: API 34, `default` x86_64 image, 2 cores, 4 GB, software graphics. No other API level,
  image or real device was tried.
- Every observation was made while UiAutomator2 was polling the screen. Whether it happens without automation is not
  tested.
- **The mechanism is unproven.** The stacks show where the main thread blocks, not why the blocking call does not
  return. No other thread refers to the four monitors the main thread holds, and both coroutine worker threads are idle.

## Why there is no `test.fail()`

The hang does not reproduce in every run (7 of 10), so a test expected to fail would turn red at random. The CI job is
removed instead.
