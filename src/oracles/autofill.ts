import { adb } from "./adb.js";

/**
 * Parsers and argument builders for the autofill service setting and `dumpsys autofill`. Formats are the ones
 * recorded in docs/evidence/p3-x-phase0.md (probe run 47673265017).
 */

const SETTING = "autofill_service";
const COMPONENT = /^[A-Za-z][A-Za-z0-9_.]*\/[A-Za-z0-9_.$]+$/;

export type AutofillSetting = { readonly kind: "unset" } | { readonly kind: "service"; readonly component: string };

/** Parses `settings get secure autofill_service`: empty or the word `null` means no service. */
export function parseAutofillSetting(text: string): AutofillSetting {
  const value = text.trim();
  if (value === "" || value === "null") return { kind: "unset" };
  return { kind: "service", component: value };
}

/** adb arguments for `settings put secure autofill_service <component>`. The component must be pkg/class. */
export function autofillPutArgs(component: string): readonly string[] {
  if (!COMPONENT.test(component)) throw new Error("autofillPutArgs: component must look like pkg/.Class");
  return ["shell", "settings", "put", "secure", SETTING, component];
}

export function autofillGetArgs(): readonly string[] {
  return ["shell", "settings", "get", "secure", SETTING];
}

/** The reset the probe used: the literal word null. */
export function autofillResetArgs(): readonly string[] {
  return ["shell", "settings", "put", "secure", SETTING, "null"];
}

export interface AutofillDump {
  /** `defaultService=` of the name resolver, or null when it is null or missing. */
  readonly defaultService: string | null;
  /** True when the dump has a "Service at 0:" block. */
  readonly serviceAtZero: boolean;
  readonly serviceUid: number | null;
  readonly noSessions: boolean;
  /** `showsFillUi:` in the Autofill UI block, or null when the line is missing. */
  readonly showsFillUi: boolean | null;
}

/** Parses the parts of `dumpsys autofill` that were seen in the probe. Anything missing becomes null or false. */
export function parseAutofillDump(dump: string): AutofillDump {
  const service = /^\s*\d+:\s*defaultService=(\S*)/m.exec(dump)?.[1];
  const uid = /Service UID:\s*(\d+)/.exec(dump)?.[1];
  const fillUi = /showsFillUi:\s*(true|false)/.exec(dump)?.[1];
  return {
    defaultService: service === undefined || service === "" || service === "null" ? null : service,
    serviceAtZero: /^\s*Service at 0:/m.test(dump),
    serviceUid: uid === undefined ? null : Number(uid),
    noSessions: /^\s*No sessions\s*$/m.test(dump),
    showsFillUi: fillUi === undefined ? null : fillUi === "true",
  };
}

/** Device calls below are thin wrappers, not covered by unit tests. */

export async function getAutofillSetting(): Promise<AutofillSetting> {
  return parseAutofillSetting((await adb([...autofillGetArgs()])).toString("utf8"));
}

export async function setAutofillService(component: string): Promise<void> {
  await adb([...autofillPutArgs(component)]);
}

export async function resetAutofillService(): Promise<void> {
  await adb([...autofillResetArgs()]);
}

export async function dumpAutofill(): Promise<AutofillDump> {
  return parseAutofillDump((await adb(["shell", "dumpsys", "autofill"])).toString("utf8"));
}
