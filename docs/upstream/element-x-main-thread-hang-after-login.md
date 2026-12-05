# Draft, not filed: main thread hangs right after password login (runBlocking in DefaultNotificationChannels)

Filing is the owner's decision. Nothing has been sent upstream.

## Version

Element X Android v26.11.1, official `app-fdroid-x86_64-release-signed.apk` from the GitHub release.

## Environment

- Android emulator, API 34, `default` x86_64 system image, 2 cores, 4 GB RAM, `-gpu swiftshader_indirect`, KVM, on a
  GitHub Actions `ubuntu-latest` runner.
- Synapse in a container on the same runner, behind an https front with a private CA installed in the emulator's user
  certificate store. Password login.
- Driven by Appium with UiAutomator2, which polls the screen during the login.

## Steps

1. Install the APK, clear its data and start it.
2. Choose "Sign in manually".
3. Replace the pre-filled server with the test server (`https://10.0.2.2:8448`) and continue.
4. Enter the user id and password and tap "Continue".

## Expected

The notification permission screen appears, followed by the other first-run prompts and the room list. In passing runs
the first prompt appears about 1.3 s after the tap.

## Actual

The screen stays on the password form with a spinner on "Continue". It did not recover in the minutes the runs waited.
The server has answered the login with 200, and the app goes on uploading keys and syncing. The app's accessibility tree
cannot be read, `dumpsys activity top` times out on the activity, and logcat shows no crash and no ANR entry.

## Failure rate

7 of 10 counted runs: 3 of 5 while the server advertised a plain-http base URL after login, 4 of 5 with https
throughout.

## Main thread stack (`debuggerd -j`, identical in four failed runs)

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

R8 has merged classes in this release build, so only the frames whose names match the source are relied on. The full main
thread dump is in [p3-ex-bug-001-main-thread-stack.txt](../evidence/p3-ex-bug-001-main-thread-stack.txt); attach it when filing.

## Source

[NotificationChannels.kt, line 124 at v26.11.1](https://github.com/element-hq/element-x-android/blob/v26.11.1/libraries/push/impl/src/main/kotlin/io/element/android/libraries/push/impl/notifications/channels/NotificationChannels.kt#L124): `DefaultNotificationChannels` runs `runBlocking` from its
constructor, here on the main thread while the logged-in dependency graph is being built. The call is still on `develop`
([line 125 at 8ef7088](https://github.com/element-hq/element-x-android/blob/8ef70888aeb5ca8eb94071ee3ce29490e4c494d7/libraries/push/impl/src/main/kotlin/io/element/android/libraries/push/impl/notifications/channels/NotificationChannels.kt#L125), checked 2026-12-05).

## Hypothesis, not verified

The constructor is reached from inside a coroutine resumption already running on the main thread (the stack shows
`DispatchedTask.run` and `EventLoop.processUnconfinedEvent` below `runBlocking`). Work that the blocking call waits for,
a preferences read or the one-time write, may need something that cannot run until the main thread is released. The dumps
do not show which suspend call is pending, so this is a guess to be checked by someone who knows the code.

## Not known

Whether it happens on a real device, on other API levels or images, or without UI automation.
