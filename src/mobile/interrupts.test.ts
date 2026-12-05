import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { decide, NOT_QUIET, type Observation, type QuietState } from "./interrupts.js";

const clean: Observation = { readable: true, interrupts: [], targetPresent: true };
const dialog: Observation = { readable: true, interrupts: ["welcome"], targetPresent: false };

/** Feeds canned screens at the given times and returns the decisions. */
function run(frames: readonly (readonly [number, Observation])[], quietMs: number): string[] {
  let state: QuietState = NOT_QUIET;
  return frames.map(([now, observation]) => {
    const result = decide(observation, now, state, quietMs);
    state = result.state;
    return result.decision.kind === "handle" ? `handle ${result.decision.id}` : result.decision.kind;
  });
}

void describe("decide", () => {
  void it("handles the first interrupt in table order", () => {
    const both: Observation = { readable: true, interrupts: ["permission", "welcome"], targetPresent: true };
    assert.deepEqual(run([[0, both]], 0), ["handle permission"]);
  });

  void it("is clear at once when no quiet period is asked for", () => {
    assert.deepEqual(run([[5, clean]], 0), ["clear"]);
  });

  void it("needs the whole quiet period without a break", () => {
    const frames = [
      [0, clean],
      [4000, clean],
      [7999, clean],
      [8000, clean],
    ] as const;
    assert.deepEqual(run(frames, 8000), ["wait", "wait", "wait", "clear"]);
  });

  void it("restarts the quiet period when a late dialog opens", () => {
    const frames = [
      [0, clean],
      [3000, dialog],
      [4000, clean],
      [11_000, clean],
      [12_000, clean],
    ] as const;
    assert.deepEqual(run(frames, 8000), ["wait", "handle welcome", "wait", "wait", "clear"]);
  });

  void it("restarts after an unreadable screen or a missing target", () => {
    const unreadable: Observation = { readable: false, interrupts: [], targetPresent: false };
    const elsewhere: Observation = { readable: true, interrupts: [], targetPresent: false };
    const frames = [
      [0, clean],
      [5000, unreadable],
      [9000, clean],
      [10_000, elsewhere],
      [20_000, clean],
      [28_000, clean],
    ] as const;
    assert.deepEqual(run(frames, 8000), ["wait", "wait", "wait", "wait", "wait", "clear"]);
  });
});
