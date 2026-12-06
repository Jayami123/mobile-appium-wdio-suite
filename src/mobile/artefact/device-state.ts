import type { Sh } from "./sh.js";

/**
 * Device settings a case changes (rotation, font scale) and the restore that puts them back. A restore that cannot be
 * verified throws `RESTORE FAILED: <setting>`; it is never swallowed (docs/plans/2026-12-06-p3-af-lane1.md, D15).
 */
export interface SettingSnapshot {
  readonly key: string;
  /** The value read before the first change, or undefined when the setting was unset (`null`). */
  readonly initial: string | undefined;
}

export function parseSetting(output: string): string | undefined {
  const value = output.trim();
  return value === "" || value === "null" ? undefined : value;
}

export function restoreCommand(snapshot: SettingSnapshot): string {
  if (!/^[a-z_]+$/.test(snapshot.key)) throw new Error("device state: bad setting key");
  if (snapshot.initial === undefined) return `settings delete system ${snapshot.key}`;
  if (!/^[A-Za-z0-9._-]+$/.test(snapshot.initial)) throw new Error("device state: bad setting value");
  return `settings put system ${snapshot.key} ${snapshot.initial}`;
}

export class RestoreError extends Error {
  constructor(what: string) {
    super(`RESTORE FAILED: ${what}`);
    this.name = "RestoreError";
  }
}

export class DeviceState {
  private readonly snapshots = new Map<string, SettingSnapshot>();

  constructor(private readonly sh: Sh) {}

  private async remember(key: string): Promise<void> {
    if (this.snapshots.has(key)) return;
    this.snapshots.set(key, { key, initial: parseSetting(await this.sh(`settings get system ${key}`)) });
  }

  private async put(key: string, value: string): Promise<void> {
    if (!/^[a-z_]+$/.test(key) || !/^[A-Za-z0-9._-]+$/.test(value)) throw new Error("device state: bad setting");
    await this.remember(key);
    await this.sh(`settings put system ${key} ${value}`);
  }

  /** Locks the accelerometer off and sets the user rotation: 0 portrait, 1 landscape. */
  async rotate(landscape: boolean): Promise<void> {
    await this.put("accelerometer_rotation", "0");
    await this.put("user_rotation", landscape ? "1" : "0");
  }

  async setFontScale(scale: number): Promise<void> {
    if (!Number.isFinite(scale) || scale < 0.5 || scale > 4) throw new Error("device state: font scale out of range");
    await this.put("font_scale", String(scale));
  }

  /** Restores every changed setting to what it was and reads each back. Throws on the first one that did not take. */
  async restoreAll(): Promise<void> {
    const failures: string[] = [];
    for (const snapshot of this.snapshots.values()) {
      try {
        await this.sh(restoreCommand(snapshot));
        const now = parseSetting(await this.sh(`settings get system ${snapshot.key}`));
        // `settings delete system font_scale` makes `settings get` answer 1.0, not null (lane 2 discovery h2): for that key unset and 1.0 are the same.
        const same =
          now === snapshot.initial ||
          (snapshot.key === "font_scale" && snapshot.initial === undefined && now === "1.0");
        if (!same) failures.push(`${snapshot.key} is ${now ?? "unset"}, was ${snapshot.initial ?? "unset"}`);
      } catch (error) {
        failures.push(`${snapshot.key}: ${error instanceof Error ? error.message : "error"}`);
      }
    }
    this.snapshots.clear();
    if (failures.length > 0) throw new RestoreError(failures.join("; "));
  }
}
