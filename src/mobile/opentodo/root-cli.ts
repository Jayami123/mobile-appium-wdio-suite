import { enableAdbRoot } from "../device.js";
import { shell } from "../../oracles/adb.js";

/**
 * Entry for scripts/ci/ot-root.sh: `adb root` with the shared retry, then `adb shell id` must show uid=0, all before any
 * Appium session starts (adb root restarts adbd and kills a running UiAutomator2 server). Exit 0 on root, 3 when root
 * failed after its tries: the attempt is then void (not a pass and not a fail). The text holds adb output only.
 */
const log = (line: string): void => {
  console.log(`ot-root: ${line}`);
};

try {
  await enableAdbRoot(log);
  const id = await shell("id");
  if (!id.includes("uid=0")) throw new Error("id did not show uid=0 after enableAdbRoot");
  log("uid=0 confirmed");
} catch (error) {
  log(`ATTEMPT VOID: ${error instanceof Error ? error.message : "unknown"}`);
  process.exitCode = 3;
}
