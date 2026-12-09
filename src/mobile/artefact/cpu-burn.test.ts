import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { completionSecond, rateAtEnd, type Sample } from "./cpu-burn.js";

/** The DefaultDispatch ticks since start of the 256 KiB outline run, recorded in CI run 47756981846 (discovery b). */
const BURN_256K: readonly Sample[] = [
  { seconds: 0, ticks: 0 },
  { seconds: 1, ticks: 120 },
  { seconds: 5, ticks: 452 },
  { seconds: 10, ticks: 946 },
  { seconds: 20, ticks: 1935 },
  { seconds: 30, ticks: 2927 },
  { seconds: 60, ticks: 5910 },
];

/** A run that finishes in about 2 s and then stays quiet (the shape the rule is for). */
const QUICK: readonly Sample[] = [
  { seconds: 0, ticks: 0 },
  { seconds: 1, ticks: 90 },
  { seconds: 2, ticks: 140 },
  { seconds: 3, ticks: 141 },
  { seconds: 4, ticks: 141 },
  { seconds: 5, ticks: 142 },
  { seconds: 6, ticks: 142 },
  { seconds: 7, ticks: 142 },
  { seconds: 8, ticks: 142 },
];

void describe("completionSecond (P3-AF-REDOS-001 rule)", () => {
  void it("reports no completion for the recorded burn: it never falls under 5 ticks a second", () => {
    const grid = Array.from({ length: 61 }, (_, s) => ({ seconds: s, ticks: s * 100 }));
    assert.equal(completionSecond(grid), undefined);
    assert.equal(completionSecond(BURN_256K.filter((s) => [1, 5, 10, 20, 30, 60].includes(s.seconds))), undefined);
  });

  void it("reports the first second whose following 3 s window is quiet", () => {
    // the window [1, 4] burns 51 ticks (17 a second); the window [2, 5] burns 2 (0.7 a second)
    assert.equal(completionSecond(QUICK), 2);
  });

  void it("is quiet when the window is exactly at the threshold (5 ticks a second is not under it)", () => {
    const edge: Sample[] = [
      { seconds: 0, ticks: 0 },
      { seconds: 3, ticks: 15 },
    ];
    assert.equal(completionSecond(edge), undefined);
    const under: Sample[] = [
      { seconds: 0, ticks: 0 },
      { seconds: 3, ticks: 14 },
    ];
    assert.equal(completionSecond(under), 0);
  });

  void it("needs both ends of a window in the series", () => {
    assert.equal(completionSecond([{ seconds: 0, ticks: 0 }]), undefined);
  });
});

void describe("rateAtEnd", () => {
  void it("reads the burn rate of the recorded series at its end (about 100 ticks a second)", () => {
    const rate = rateAtEnd(BURN_256K);
    assert.ok(rate !== undefined && rate > 90 && rate < 110, `rate ${String(rate)}`);
  });

  void it("reads the quiet tail of the quick series as nearly zero", () => {
    assert.equal(rateAtEnd(QUICK), 0);
  });

  void it("is undefined for an empty or too short series", () => {
    assert.equal(rateAtEnd([]), undefined);
    assert.equal(rateAtEnd([{ seconds: 0, ticks: 0 }]), undefined);
  });
});
