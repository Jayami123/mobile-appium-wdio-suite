import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { screenshot } from "../oracles/adb.js";

/**
 * Writes ordered evidence (UI hierarchy XML plus PNG) for every step, so each tap has a dump taken before it.
 * Files go under artifacts/, which is uploaded only after the secret scan passes.
 */
export class Evidence {
  private index = 0;

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  /** Saves the current page source and a screenshot under an ordered name. Returns the page source text. */
  async capture(label: string, pageSource: string): Promise<string> {
    this.index += 1;
    const base = `${String(this.index).padStart(3, "0")}-${label.replace(/[^a-z0-9-]/gi, "-")}`;
    writeFileSync(join(this.dir, `${base}.xml`), pageSource, "utf8");
    try {
      writeFileSync(join(this.dir, `${base}.png`), await screenshot());
    } catch {
      writeFileSync(join(this.dir, `${base}.png.missing`), "screenshot unavailable at this step\n", "utf8");
    }
    return pageSource;
  }

  /** Appends one action line. Never includes credential values; callers pass names only. */
  log(line: string): void {
    const file = join(this.dir, "actions.log");
    writeFileSync(file, `${line}\n`, { encoding: "utf8", flag: "a" });
  }
}
