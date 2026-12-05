import { browser } from "@wdio/globals";
import {
  buildValid,
  FORMATS,
  hostileVariant,
  HOSTILE_KINDS,
  MIME,
  type Format,
} from "../../../src/fixtures/artefact-hostile.js";
import { deviceSha256, freeBytes, placeBytes, removeFromDownloads } from "../../../src/mobile/artefact/files.js";
import { openThroughPicker } from "../../../src/mobile/artefact/open.js";
import { currentRunId, sentinelName, sentinelPrefix } from "../../../src/mobile/artefact/sentinel.js";
import { adb } from "../../../src/oracles/adb.js";
import type { Discovery } from "./common.js";

/**
 * Positive control and hostile variants of the given formats through the picker route (D3, D4). For each file: placed
 * under a sentinel name, opened, observed at 3 s and 9 s (names, package, process), source hash before and after,
 * removed. Observation only.
 */
export async function openFormats(d: Discovery, formats: readonly Format[]): Promise<void> {
  const prefix = sentinelPrefix(currentRunId(), "P3-AF-DISC");
  const free = await freeBytes();
  d.json("free-space", { freeBytes: free });
  const todo: { format: Format; label: string; bytes: Buffer; name: string }[] = [];
  for (const format of formats) {
    todo.push({ format, label: "valid", bytes: buildValid(format), name: sentinelName(prefix, `valid.${format}`) });
    for (const kind of HOSTILE_KINDS) {
      const variant = hostileVariant(format, kind, free ?? 0);
      if (variant === undefined) d.log(`no ${kind} variant for ${format} (free space ${String(free)})`);
      else todo.push({ format, label: kind, bytes: variant.bytes, name: sentinelName(prefix, variant.suffix) });
    }
  }
  const results: Record<string, unknown>[] = [];
  for (const item of todo) {
    if (!d.hasBudget(`${item.format} ${item.label}`)) break;
    const record: Record<string, unknown> = {
      format: item.format,
      label: item.label,
      bytes: item.bytes.length,
      mime: MIME[item.format],
    };
    const result = await d.probe(`open ${item.format} ${item.label}`, async () => {
      await adb(["logcat", "-c"]);
      const placed = await placeBytes(item.name, item.bytes);
      record["listedByMediaStore"] = placed.listed;
      const before = await deviceSha256(placed.path);
      const t0 = Date.now();
      try {
        await openThroughPicker(browser, d.app, d.common, item.name);
        record["pickerRoute"] = "opened";
      } catch (error) {
        record["pickerRoute"] = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "error";
      }
      record["afterPickerMs"] = Date.now() - t0;
      await browser.pause(3000);
      record["at3s"] = await d.names();
      await d.snap(`${item.format}-${item.label}-3s`);
      await browser.pause(6000);
      record["at9s"] = await d.names();
      await d.snap(`${item.format}-${item.label}-9s`);
      record["process"] = await d.processState();
      record["sourceHashUnchanged"] = before === (await deviceSha256(placed.path));
      return true;
    });
    record["completed"] = result === true;
    results.push(record);
    await d.probe(`cleanup ${item.name}`, async () => removeFromDownloads(item.name));
    await d.probe("reset to home", async () => d.resetToHome());
  }
  d.json(`open-${formats.join("-")}`, results);
}

export const ALL_FORMATS = FORMATS;
