// TEMPORARY (CLAUDE.md, artefact exception). Removed with the discovery spec once the markers are frozen (D12).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pngStats, type PngStats, type Region } from "./png-stats.js";

/** Rejects when `work` takes longer than `ms`. The work itself is not cancelled; the next question carries on. */
export function withBudget<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${what}: budget of ${String(ms / 1000)} s used up`));
    }, ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** The area where a rendered page sits on the 320x640 emulator screen: no status bar, no bottom bar. */
export const PAGE_AREA: Region = { left: 0.05, top: 0.12, right: 0.95, bottom: 0.88 };

export interface ScreenStats {
  readonly full: PngStats;
  readonly page: PngStats;
}

export function screenStats(png: Uint8Array): ScreenStats {
  return { full: pngStats(png), page: pngStats(png, PAGE_AREA) };
}

export interface Row {
  readonly question: string;
  readonly ok: boolean;
  readonly seconds: number;
  readonly note: string;
}

/** One row per question. A question that fails is a row, never an error: nothing here asserts. */
export class Discovery {
  readonly rows: Row[] = [];
  readonly facts: Record<string, string> = {};

  constructor(
    readonly dir: string,
    private readonly log: (line: string) => void,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  async question(question: string, budgetMs: number, work: () => Promise<string>): Promise<void> {
    const started = Date.now();
    this.log(`step: ${question}`);
    let row: Row;
    try {
      const note = await withBudget(work(), budgetMs, question);
      row = { question, ok: true, seconds: Math.round((Date.now() - started) / 1000), note };
    } catch (error) {
      const note = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? "") : "unknown";
      row = { question, ok: false, seconds: Math.round((Date.now() - started) / 1000), note };
    }
    this.rows.push(row);
    this.log(`${question}: ${row.ok ? "done" : "FAILED"} in ${String(row.seconds)} s: ${row.note}`);
    this.write();
  }

  save(name: string, content: string | Uint8Array): void {
    writeFileSync(join(this.dir, name), content);
  }

  write(): void {
    this.save("results.json", JSON.stringify({ rows: this.rows, facts: this.facts }, null, 2));
  }

  table(): string {
    return this.rows
      .map((r) => `${r.ok ? "ok    " : "FAILED"} ${String(r.seconds).padStart(4)} s  ${r.question}: ${r.note}`)
      .join("\n");
  }
}
