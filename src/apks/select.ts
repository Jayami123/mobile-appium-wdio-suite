import type { ApkPin, PinsFile } from "./verify.js";

/**
 * Picks the pins named by `only`, a comma list of keys from `apps`. `undefined` or an empty string means all pins.
 * Whitespace around keys is trimmed and duplicates are harmless. An unknown key throws and names the key, never a value.
 */
export function selectPins(pins: PinsFile, only: string | undefined): ApkPin[] {
  const all = Object.keys(pins.apps);
  if (only === undefined || only.trim() === "") return all.map((key) => pinOf(pins, key));
  const keys = only
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key !== "");
  const picked: ApkPin[] = [];
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(pins.apps, key)) throw new Error(`pins: unknown app key ${key}`);
    picked.push(pinOf(pins, key));
  }
  return picked;
}

function pinOf(pins: PinsFile, key: string): ApkPin {
  const pin = pins.apps[key];
  if (pin === undefined) throw new Error(`pins: unknown app key ${key}`);
  return pin;
}
