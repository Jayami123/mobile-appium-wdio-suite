import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { typeInto } from "./typing.js";

const VALUE = "placeholder-master-password-0123456789";

/** A browser with only what typeInto and settle touch. waitUntil answers on the first true check. */
function fake(options: { keyboard?: boolean; failExecute?: boolean; failClick?: boolean } = {}) {
  const calls: string[] = [];
  const typed: string[] = [];
  const element = {
    isExisting: () => Promise.resolve(true),
    click: () => {
      calls.push("click");
      return options.failClick === true ? Promise.reject(new Error(`driver says ${VALUE}`)) : Promise.resolve();
    },
    clearValue: () => {
      calls.push("clear");
      return Promise.resolve();
    },
    setValue: (text: string, opts?: { mask?: boolean }) => {
      calls.push(`setValue mask=${String(opts?.mask)}`);
      typed.push(text);
      return Promise.resolve();
    },
    getText: () => {
      calls.push("getText");
      return Promise.resolve(VALUE);
    },
  };
  const browser = {
    $: () => element,
    execute: (script: string, args: { text: string }) => {
      calls.push(`execute ${script}`);
      typed.push(args.text);
      return options.failExecute === true ? Promise.reject(new Error(`driver says ${args.text}`)) : Promise.resolve();
    },
    isKeyboardShown: () => Promise.resolve(options.keyboard === true),
    hideKeyboard: () => {
      calls.push("hide");
      return Promise.resolve();
    },
    waitUntil: async (condition: () => Promise<boolean>) => {
      for (let i = 0; i < 5; i++) if (await condition()) return true;
      throw new Error("waitUntil: not true");
    },
  } as unknown as WebdriverIO.Browser;
  return { browser, calls, typed };
}

void describe("typeInto, secret fields", () => {
  void it("types a secret with mobile: type, never reads it back, hides the keyboard, and logs the name and length only", async () => {
    const f = fake({ keyboard: true });
    const log: string[] = [];
    await typeInto(f.browser, "#pw", VALUE, {
      name: "password",
      secret: true,
      method: "mobile: type",
      handlers: [],
      log: (l) => log.push(l),
    });
    assert.deepEqual(f.calls, ["click", "clear", "execute mobile: type", "hide"]);
    assert.deepEqual(f.typed, [VALUE]);
    assert.ok(!f.calls.includes("getText"), "a secret field is never read back");
    assert.ok(log.some((l) => l.includes("password") && l.includes(String(VALUE.length))));
    assert.ok(
      log.every((l) => !l.includes(VALUE)),
      "the value is never logged",
    );
  });

  void it("still masks a secret typed with setValue", async () => {
    const f = fake();
    await typeInto(f.browser, "#pw", VALUE, { name: "password", secret: true, handlers: [], log: () => undefined });
    assert.deepEqual(f.calls, ["setValue mask=true"]);
  });

  void it("reports a failed secret typing in its own words, without the driver's text", async () => {
    for (const failing of [{ failExecute: true }, { failClick: true }]) {
      const f = fake(failing);
      await assert.rejects(
        typeInto(f.browser, "#pw", VALUE, {
          name: "password",
          secret: true,
          method: "mobile: type",
          handlers: [],
          log: () => undefined,
        }),
        (error: Error) => error.message === "password: mobile: type failed" && !error.message.includes(VALUE),
      );
    }
  });
});
