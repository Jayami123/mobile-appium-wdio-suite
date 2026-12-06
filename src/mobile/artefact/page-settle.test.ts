import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { expectedPageHeight, type PageRect } from "./link-geometry.js";
import {
  isValidPage,
  PageUnsettledError,
  type PageClock,
  SETTLE_STEP_MS,
  SETTLE_TIMEOUT_MS,
  waitForSettledPage,
} from "./page-settle.js";

/** A clock that only moves when sleep is called. */
function fakeClock(): PageClock & { readonly sleeps: number[] } {
  let now = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => now,
    sleep: (ms: number) => {
      sleeps.push(ms);
      now += ms;
      return Promise.resolve();
    },
  };
}

/** The page of a 320-pixel-wide screen: a valid rect is top 75, height 414 (expectedPageHeight(320) is 414.1). */
const VALID: PageRect = { left: 0, top: 75, width: 320, height: 414, method: "screenshot-white-band" };
/** The title chip covering the edge columns: the rect is cut short at the top, as in the failing run. */
const CHIP: PageRect = { left: 0, top: 103, width: 320, height: 386, method: "screenshot-white-band" };

/**
 * A fake getter: screenshot n is the PNG stand-in `Uint8Array([n])`, and the fake measure reads n from the list of
 * rects it was given (the last rect repeats). The getter counts its calls.
 */
function fakeScreens(rects: readonly (PageRect | undefined)[]): {
  getShot: () => Promise<Uint8Array>;
  measure: (png: Uint8Array) => PageRect | undefined;
  calls: () => number;
} {
  let calls = 0;
  const pick = (index: number): PageRect | undefined => rects[Math.min(index, rects.length - 1)];
  return {
    getShot: () => {
      calls += 1;
      return Promise.resolve(Uint8Array.of(calls - 1));
    },
    measure: (png: Uint8Array) => pick(png[0] ?? 0),
    calls: () => calls,
  };
}

void describe("page-settle: waitForSettledPage (P3-AF-PDFACT-001 title chip)", () => {
  void it("the cross-check: a full-width page is valid and the chip-covered rect is not", () => {
    assert.equal(isValidPage(VALID), true);
    assert.equal(isValidPage(CHIP), false);
    assert.ok(Math.abs(expectedPageHeight(320) - 414) < 1);
  });

  void it("valid at once: one attempt, no wait", async () => {
    const screens = fakeScreens([VALID]);
    const clock = fakeClock();
    const settled = await waitForSettledPage(screens.getShot, { clock, measure: screens.measure });
    assert.equal(settled.attempts, 1);
    assert.equal(settled.page, VALID);
    assert.equal(screens.calls(), 1);
    assert.deepEqual(clock.sleeps, []);
  });

  void it("chip-covered twice, then valid: resolves on the third attempt, 500 ms apart", async () => {
    const screens = fakeScreens([CHIP, CHIP, VALID]);
    const clock = fakeClock();
    const seen: Array<PageRect | undefined> = [];
    const settled = await waitForSettledPage(screens.getShot, {
      clock,
      measure: screens.measure,
      onAttempt: (_attempt, page) => seen.push(page),
    });
    assert.equal(settled.attempts, 3);
    assert.equal(settled.page, VALID);
    assert.equal(screens.calls(), 3);
    assert.deepEqual(clock.sleeps, [SETTLE_STEP_MS, SETTLE_STEP_MS]);
    assert.deepEqual(seen, [CHIP, CHIP, VALID]);
  });

  void it("a screenshot the device refuses counts as an attempt and is not measured", async () => {
    let calls = 0;
    const clock = fakeClock();
    const settled = await waitForSettledPage(
      () => {
        calls += 1;
        return Promise.resolve(calls === 1 ? undefined : Uint8Array.of(1));
      },
      { clock, measure: () => VALID },
    );
    assert.equal(settled.attempts, 2);
  });

  void it("never valid: rejects with the attempt count and the last measured top and height", async () => {
    const screens = fakeScreens([CHIP]);
    const clock = fakeClock();
    await assert.rejects(waitForSettledPage(screens.getShot, { clock, measure: screens.measure }), (error: unknown) => {
      assert.ok(error instanceof PageUnsettledError);
      // 0 ms to 8000 ms in 500 ms steps is 17 screenshots.
      assert.equal(error.attempts, 17);
      assert.equal(screens.calls(), 17);
      assert.ok(error.lastPage !== undefined);
      assert.equal(error.lastPage.top, 103);
      assert.equal(error.lastPage.height, 386);
      assert.ok(error.lastPng !== undefined);
      assert.match(error.message, /disagrees with the full-width layout by more than 2 px \(harness\)/);
      assert.match(error.message, /last measured top 103 height 386/);
      assert.match(error.message, /after 17 attempt\(s\)/);
      return true;
    });
    assert.equal(clock.now(), SETTLE_TIMEOUT_MS);
  });

  void it("no page region at all: rejects with the attempt count and says no region was found", async () => {
    const screens = fakeScreens([undefined]);
    const clock = fakeClock();
    await assert.rejects(
      waitForSettledPage(screens.getShot, { clock, measure: screens.measure, timeoutMs: 1_000 }),
      (error: unknown) => {
        assert.ok(error instanceof PageUnsettledError);
        assert.equal(error.attempts, 3);
        assert.equal(error.lastPage, undefined);
        assert.match(error.message, /no page region was found after 3 attempt\(s\)/);
        return true;
      },
    );
  });
});
