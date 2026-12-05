import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { typeValue, type TypeTarget, type TypingBrowser } from "./typing.js";

const VALUE = "placeholder-master-password-0123456789";

function fake(options: { keyboard?: boolean; failExecute?: boolean; failFocus?: boolean; fieldText?: string } = {}) {
  const calls: string[] = [];
  const typed: string[] = [];
  const browser: TypingBrowser = {
    execute: (script, args) => {
      calls.push(`execute ${script}`);
      typed.push(args.text);
      return options.failExecute === true ? Promise.reject(new Error(`driver says ${args.text}`)) : Promise.resolve();
    },
    isKeyboardShown: () => Promise.resolve(options.keyboard === true),
    hideKeyboard: () => Promise.resolve(void calls.push("hide")),
  };
  const target: TypeTarget = {
    focus: () =>
      options.failFocus === true
        ? Promise.reject(new Error("driver says nothing"))
        : Promise.resolve(void calls.push("focus")),
    text: () => Promise.resolve(options.fieldText ?? VALUE),
  };
  return { browser, target, calls, typed };
}

void describe("typeValue", () => {
  void it("focuses, types with mobile: type, hides the keyboard, and logs the name and length only", async () => {
    const { browser, target, calls, typed } = fake({ keyboard: true });
    const log: string[] = [];
    await typeValue(browser, target, VALUE, { name: "password", secret: true, log: (l) => log.push(l) });
    assert.deepEqual(calls, ["focus", "execute mobile: type", "hide"]);
    assert.deepEqual(typed, [VALUE]);
    assert.equal(log.join("\n").includes(VALUE), false);
    assert.match(log.join("\n"), /password: typed with mobile: type, 38 characters \(not read back\)/);
  });

  void it("never reads a secret field back", async () => {
    const { browser, target } = fake();
    let read = 0;
    const spying: TypeTarget = { ...target, text: () => Promise.resolve(String(++read)) };
    await typeValue(browser, spying, VALUE, { name: "password", secret: true, log: () => undefined });
    assert.equal(read, 0);
  });

  void it("reads a plain field back and fails, by name and without the value, when it does not match", async () => {
    const ok = fake({ fieldText: "qa@example.test" });
    await typeValue(ok.browser, ok.target, "qa@example.test", { name: "email", secret: false, log: () => undefined });
    const bad = fake({ fieldText: "something else" });
    await assert.rejects(
      typeValue(bad.browser, bad.target, "qa@example.test", { name: "email", secret: false, log: () => undefined }),
      (e: Error) => e.message === "email: the field does not hold what was typed",
    );
  });

  void it("throws its own text when the driver fails, never the driver's (which could hold the value)", async () => {
    const { browser, target } = fake({ failExecute: true });
    await assert.rejects(
      typeValue(browser, target, VALUE, { name: "password", secret: true, log: () => undefined }),
      (e: Error) => e.message === "password: mobile: type failed" && !e.message.includes(VALUE),
    );
    const noFocus = fake({ failFocus: true });
    await assert.rejects(
      typeValue(noFocus.browser, noFocus.target, VALUE, { name: "password", secret: true, log: () => undefined }),
      /could not focus the field/,
    );
  });
});
