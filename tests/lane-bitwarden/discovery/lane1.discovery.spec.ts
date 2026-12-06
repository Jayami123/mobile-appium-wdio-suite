import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "@wdio/globals";
import { BW, BW_HANDLERS, signInSteps } from "../../../src/mobile/bitwarden/screens.js";
import { readCa, readRunnerSeed } from "../../../src/mobile/bitwarden/seed.js";
import { DOCKER } from "../../../src/mobile/bitwarden/server-log.js";
import { loginIps, routeLines } from "../../../src/mobile/bitwarden/server-window.js";
import { sentinel } from "../../../src/mobile/bitwarden/sentinel.js";
import { base32Decode, totp, waitForFreshStepMs } from "../../../src/mobile/bitwarden/totp.js";
import { typeValue } from "../../../src/mobile/bitwarden/typing.js";
import { VwClient, httpsTransport, type VwSession } from "../../../src/mobile/bitwarden/vw-api.js";
import { shell } from "../../../src/oracles/adb.js";
import { launchFresh } from "../../../src/mobile/device.js";
import { readAppIdentity } from "../../../src/mobile/pins.js";
import { waitReady } from "../../../src/mobile/ready.js";
import { SmokeRun } from "../../../src/mobile/smoke-run.js";
import { tapOn } from "../../../src/mobile/typing.js";

/**
 * TEMPORARY lane 1 discovery (uncounted, never asserts, removed in the first counted push; CLAUDE.md exception, PR 0).
 * Walks every lane 1 flow and dumps each screen so the selectors can be frozen from real dumps. Every probe is wrapped:
 * a probe that fails is logged by name and the walk goes on. Values typed here are the seeded master password (secret,
 * never read back) and run-unique fake sentinels.
 */
const byTextContains = (text: string): string => `android=new UiSelector().textContains("${text}")`;
const byDesc = (text: string): string => `android=new UiSelector().descriptionContains("${text}")`;
const byId = (id: string): string => `android=new UiSelector().resourceId("${id}")`;

void describe("Bitwarden lane 1 discovery (temporary)", () => {
  it("walks the lane 1 flows and dumps every screen", async () => {
    const run = new SmokeRun("bitwarden");
    const seed = readRunnerSeed(process.cwd());
    const app = readAppIdentity(process.cwd(), "bitwarden");
    const common = { handlers: run.watch(BW_HANDLERS), log: run.log };
    const runId = process.env["GITHUB_RUN_ID"] ?? "local";
    const outDir = join(process.cwd(), "artifacts", "bitwarden", "run");
    const client = new VwClient(httpsTransport(seed.runnerUrl, readCa(seed)));
    const started = new Date().toISOString();

    const probe = async (name: string, fn: () => Promise<unknown>): Promise<void> => {
      const t0 = Date.now();
      try {
        const result = await fn();
        const note = typeof result === "string" ? result : "ok";
        run.log(`probe ${name}: ${note} (${String(Date.now() - t0)} ms)`);
      } catch (error) {
        run.log(
          `probe ${name}: FAILED ${error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "?"} (${String(Date.now() - t0)} ms)`,
        );
      }
      await run.snapshot(browser, `after-${name}`);
    };
    const tap = (name: string, selector: string, timeoutMs = 10_000): Promise<void> =>
      tapOn(browser, selector, { ...common, name, timeoutMs });
    const type = async (name: string, selector: string, value: string, secret: boolean): Promise<void> => {
      await typeValue(
        {
          execute: (script, args) => browser.execute(script, args),
          isKeyboardShown: () => browser.isKeyboardShown(),
          hideKeyboard: () => browser.hideKeyboard(),
        },
        { focus: () => tap(`focus ${name}`, selector), text: () => browser.$(selector).getText() },
        value,
        { name, secret, log: run.log },
      );
    };
    /** The visible TextView texts of the screen, for the log (sentinel names only, never a secret). */
    const texts = async (): Promise<string> => {
      const views = await browser.$$('android=new UiSelector().className("android.widget.TextView")');
      const out: string[] = [];
      for (const v of views.slice(0, 20)) out.push(await v.getText());
      return out.filter((t) => t !== "").join(" | ");
    };
    const tapUnlock = async (): Promise<void> => {
      for (const selector of [byId("UnlockButton"), byDesc("Unlock"), byTextContains("Unlock")]) {
        if (await browser.$(selector).isDisplayed()) {
          await tap("unlock", selector);
          run.log(`unlock control: ${selector}`);
          return;
        }
      }
      throw new Error("no unlock control found");
    };
    const serverWindow = async (label: string, since: string): Promise<void> => {
      const name = await DOCKER.containerName();
      if (name === undefined) return;
      const log = await DOCKER.logsSince(name, since);
      writeFileSync(join(outDir, `vaultwarden-${label}.log`), log, "utf8");
      run.log(
        `server window ${label}: ${String(routeLines(log).length)} route lines, login ips: ${loginIps(log).join(",") || "none"}`,
      );
    };
    const signIn = async (email: string): Promise<void> => {
      await launchFresh(browser, app, run.log);
      for (const step of signInSteps(browser, { ...seed, email }, common)) await run.step(browser, step);
    };

    // 1. Seeded login, item create.
    const itemName = sentinel(runId, "disc", "name");
    await signIn(seed.email);
    await probe("vault-list", async () => {
      await waitReady(browser, async () => browser.$(BW.vaultTitle).isDisplayed(), {
        what: "vault title",
        timeoutMs: 90_000,
      });
    });
    await probe("add-item-tap", () => tap("add-item", BW.vaultAddItem));
    await probe("type-chooser-login", () => tap("type-login", byId("AlertSelectionOption")));
    // Run 47577930959: choosing Login opened the "Bitwarden Autofill Service" dialog (AcceptAlertButton "Okay" only).
    // The autofill service is never enabled in this lane: the dialog is dismissed with Back or Okay only, and the path is recorded.
    await probe("autofill-dialog-text", async () => {
      const title = await browser.$(byId("AlertTitleText")).getText();
      const body = await browser.$(byId("AlertContentText")).getText();
      return `dialog title "${title}", text "${body}"`;
    });
    await probe("autofill-dialog-back", async () => {
      await browser.back();
    });
    await probe("autofill-dialog-still-shown", async () => {
      const shown = await browser.$(byId("AcceptAlertButton")).isDisplayed();
      if (shown) await tap("autofill okay", byId("AcceptAlertButton"));
      return `dismissed by: ${shown ? "Okay (Back did not dismiss it)" : "Back"}; package now ${await browser.getCurrentPackage()}`;
    });
    await probe("new-item-name", () =>
      type("item name", 'android=new UiSelector().className("android.widget.EditText").instance(0)', itemName, false),
    );
    await probe("new-item-username", () =>
      type(
        "item username",
        'android=new UiSelector().className("android.widget.EditText").instance(1)',
        sentinel(runId, "disc", "user"),
        false,
      ),
    );
    await probe("new-item-password", () =>
      type(
        "item password",
        'android=new UiSelector().className("android.widget.EditText").instance(2)',
        sentinel(runId, "disc", "pw"),
        false,
      ),
    );
    await probe("new-item-save", () => tap("save", byId("SaveButton")));
    await probe("vault-list-with-item", async () => {
      await waitReady(browser, async () => browser.$(byTextContains(itemName)).isDisplayed(), {
        what: "item in the list",
        timeoutMs: 20_000,
      });
    });
    const afterCreate = new Date().toISOString();
    await serverWindow("after-create", started);
    let seeded: VwSession | undefined;
    await probe("runner-list", async () => {
      seeded = await client.login(seed.email, seed.masterPassword);
      const list = await client.listCiphers(seeded);
      return `${String(list.length)} cipher(s), hasCipherKey=${list.map((c) => String(c.hasCipherKey)).join(",")}, name matches=${String(list.some((c) => c.name === itemName))}`;
    });

    // 2. Item view and edit screen.
    await probe("item-open", () => tap("open item", byTextContains(itemName)));
    await probe("item-view-texts", () => texts());
    await probe("item-options-open", () => tap("item options", byId("HeaderBarOptionsButton")));
    await probe("item-options-close", async () => {
      await browser.back();
    });
    await probe("item-edit-open", () => tap("edit", byDesc("Edit")));
    await probe("item-edit-texts", () => texts());
    await probe("item-edit-back", async () => {
      await browser.back();
    });
    await probe("item-view-back", async () => {
      await browser.back();
    });

    // 3. Settings, Account security, lock.
    await probe("settings-tab", () => tap("settings tab", byId("SettingsTab")));
    await probe("account-security", () => tap("account security", byTextContains("Account security")));
    await probe("vault-timeout-chooser", () => tap("vault timeout", byId("VaultTimeoutChooser")));
    await probe("vault-timeout-dialog-close", async () => {
      await browser.back();
    });
    await probe("timeout-action-chooser", () => tap("timeout action", byId("VaultTimeoutActionChooser")));
    await probe("timeout-action-dialog-close", async () => {
      await browser.back();
    });
    // Run 47577930959: LockNowLabel is not on Account security in this build. Look at the vault options and the account switcher.
    await probe("back-to-settings", async () => {
      await browser.back();
    });
    await probe("vault-tab", () => tap("vault tab", byId("VaultTab")));
    await probe("vault-options-open", () => tap("options", byId("HeaderBarOptionsButton")));
    await probe("vault-options-close", async () => {
      await browser.back();
    });
    await probe("account-switcher-open", () => tap("account", byId("CurrentActiveAccount")));
    await probe("lock-now", () => tap("lock", byDesc("Lock")));
    let locked = await browser.$(byId("MasterPasswordEntry")).isDisplayed();
    run.log(`lock found and unlock screen shown: ${String(locked)}`);
    if (!locked) {
      // Plan correction path (condition 4): Session timeout = Immediately, then background and return.
      await probe("fallback-back-to-vault", async () => {
        await browser.back();
        await tap("settings tab", byId("SettingsTab"));
      });
      await probe("fallback-account-security", () => tap("account security", byId("AccountSecuritySettingsButton")));
      await probe("fallback-timeout-chooser", () => tap("vault timeout", byId("VaultTimeoutChooser")));
      await probe("fallback-timeout-immediately", () =>
        tap(
          "immediately",
          '//android.view.View[@resource-id="AlertRadioButtonOption"][.//android.widget.TextView[@text="Immediately"]]',
        ),
      );
      await probe("fallback-home-and-return", async () => {
        await shell("input keyevent KEYCODE_HOME");
        await new Promise((r) => setTimeout(r, 2_000)); // let the app reach the background before it returns
        await shell(`am start -W -n ${app.appPackage}/${app.appActivity}`);
        await waitReady(browser, async () => (await browser.getCurrentPackage()) === app.appPackage, {
          what: "app foreground",
          timeoutMs: 30_000,
        });
        locked = await browser.$(byId("MasterPasswordEntry")).isDisplayed();
        return `unlock screen shown after background: ${String(locked)}`;
      });
    }

    // 4. Unlock screen, wrong password, then the right one.
    await probe("unlock-wrong", async () => {
      await type("unlock wrong password", byId("MasterPasswordEntry"), sentinel(runId, "disc", "wrong"), true);
      await tapUnlock();
    });
    await probe("unlock-wrong-texts", async () => {
      await new Promise((r) => setTimeout(r, 1_500)); // let the error draw before it is read
      return texts();
    });
    await probe("unlock-right", async () => {
      await type("unlock password", byId("MasterPasswordEntry"), seed.masterPassword, true);
      await tapUnlock();
      await waitReady(browser, async () => browser.$(BW.vaultTitle).isDisplayed(), {
        what: "vault after unlock",
        timeoutMs: 60_000,
      });
    });

    // 5. Settings, Other, Sync now.
    await probe("settings-other", async () => {
      await tap("settings tab", byId("SettingsTab"));
      await tap("other", byTextContains("Other"));
    });
    await probe("other-sync-now", () => tap("sync now", byId("SyncNowButton")));
    await probe("other-controls", async () => {
      const found: string[] = [];
      for (const id of ["ClearClipboardChooser", "AllowScreenCaptureSwitch"]) {
        found.push(`${id}=${String(await browser.$(byId(id)).isDisplayed())}`);
      }
      return found.join(" ");
    });

    // 6. Runner probes: grant lines and IPs, runtime users B and C, two-step screen, 2FA body names.
    const stamp = `p3bw-${runId}`;
    const emailB = `${stamp}-b@p3.test`;
    const emailC = `${stamp}-c@p3.test`;
    let userB: VwSession | undefined;
    let userC: VwSession | undefined;
    await probe("register-b-and-c", async () => {
      await client.register(emailB, seed.masterPassword);
      await client.register(emailC, seed.masterPassword);
      userB = await client.login(emailB, seed.masterPassword);
      userC = await client.login(emailC, seed.masterPassword);
      return "registered and logged in";
    });
    await probe("b-cipher", async () => {
      if (userB === undefined) throw new Error("no user B");
      const id = await client.createLogin(userB, sentinel(runId, "disc", "bname"), "u", "p");
      if (seeded !== undefined) {
        const statuses = [];
        for (const method of ["GET", "PUT", "DELETE"] as const) {
          statuses.push(
            `${method}=${String((await client.rawCipher(seeded, method, id, method === "PUT" ? {} : undefined)).status)}`,
          );
        }
        return `IDOR statuses as the seeded user: ${statuses.join(" ")}`;
      }
    });
    let totpKey = "";
    await probe("c-enable-totp", async () => {
      if (userC === undefined) throw new Error("no user C");
      const { key, verificationToken } = await client.authenticatorKey(userC, seed.masterPassword);
      totpKey = key;
      const wait = waitForFreshStepMs(Date.now());
      if (wait > 0) await new Promise((r) => setTimeout(r, wait)); // RFC 6238 step passage, D7
      const status = await client.enableAuthenticator(
        userC,
        key,
        totp(base32Decode(key), Date.now()),
        verificationToken,
      );
      return `enable status ${String(status)}`;
    });
    await probe("c-grant-without-code", async () => {
      const result = await client.tryLogin(emailC, seed.masterPassword);
      const names = ((): string => {
        try {
          return Object.keys(JSON.parse(result.text) as Record<string, unknown>).join(",");
        } catch {
          return "not json";
        }
      })();
      return `status ${String(result.status)}, body field names: ${names}`;
    });
    await probe("c-two-step-screen", async () => {
      await signIn(emailC);
      await new Promise((r) => setTimeout(r, 3_000)); // let the two-step screen draw before the dump
    });
    const codeField = 'android=new UiSelector().className("android.widget.EditText").instance(0)';
    await probe("c-two-step-locator", async () => {
      const count = (await browser.$$('android=new UiSelector().className("android.widget.EditText")')).length;
      return `code field locator: ${codeField} (EditText count ${String(count)})`;
    });
    await probe("c-two-step-wrong", async () => {
      await type(
        "two-step wrong code",
        'android=new UiSelector().className("android.widget.EditText").instance(0)',
        "000000",
        false,
      );
      await tap("continue", byDesc("Continue"));
    });
    await probe("c-two-step-wrong-texts", async () => {
      await new Promise((r) => setTimeout(r, 1_500)); // let the error draw before it is read
      return texts();
    });
    await probe("c-two-step-right", async () => {
      const wait = waitForFreshStepMs(Date.now());
      if (wait > 0) await new Promise((r) => setTimeout(r, wait)); // RFC 6238 step passage, D7
      await browser.$(codeField).clearValue();
      await type(
        "two-step code",
        'android=new UiSelector().className("android.widget.EditText").instance(0)',
        totp(base32Decode(totpKey), Date.now()),
        false,
      );
      await tap("continue", byDesc("Continue"));
      await waitReady(browser, async () => browser.$(BW.vaultTitle).isDisplayed(), {
        what: "vault as C",
        timeoutMs: 60_000,
      });
    });
    await serverWindow("after-two-step", afterCreate);

    // 7. Cleanup (rule 24), then the one stamp probe last (it removes the seeded user's devices).
    await probe("cleanup", async () => {
      for (const [session, password] of [
        [userB, seed.masterPassword],
        [userC, seed.masterPassword],
      ] as const) {
        if (session !== undefined) await client.deleteAccount(session, password);
      }
      if (seeded !== undefined)
        for (const c of await client.listCiphers(seeded))
          if (c.name.startsWith(stamp)) await client.deleteCipher(seeded, c.id);
    });
    await probe("stamp-then-sync", async () => {
      await signIn(seed.email);
      await waitReady(browser, async () => browser.$(BW.vaultTitle).isDisplayed(), {
        what: "vault",
        timeoutMs: 90_000,
      });
      if (seeded === undefined) throw new Error("no runner session");
      const status = await client.securityStamp(seeded, seed.masterPassword);
      await tap("settings tab", byId("SettingsTab"));
      await tap("other", byTextContains("Other"));
      await tap("sync now", byId("SyncNowButton"));
      await new Promise((r) => setTimeout(r, 5_000)); // let the sync answer before the dump
      return `security-stamp status ${String(status)}`;
    });
    await serverWindow("final", started);
  });
});
