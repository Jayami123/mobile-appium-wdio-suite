import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { gate, type AllowEntry } from "./a11y-gate.js";
import type { AuditItem } from "./audit.js";

const item = (name: string, bounds: string): AuditItem => ({
  cls: "v",
  bounds,
  name,
  strictNamed: name !== "",
  mergedNamed: name !== "",
  widthDp: 40,
  heightDp: 40,
  insideDisplay: true,
});
const ALLOW: AllowEntry[] = [
  { screen: "home", kind: "small", finding: "P3-AF-BUG-003", match: "All" },
  { screen: "settings", kind: "unnamed", finding: "P3-AF-BUG-003", match: "[1,1][2,2]" },
];

void describe("the accessibility gate", () => {
  void it("passes when every failure is allowed and every entry still reproduces", () => {
    const r = gate("home", "small", [item("All", "[0,0][1,1]")], ALLOW);
    assert.deepEqual(r.failures, []);
    assert.equal(r.allowed.length, 1);
    assert.deepEqual(r.stale, []);
  });

  void it("fails on a failure that is not on the list", () => {
    const r = gate("home", "small", [item("All", "[0,0][1,1]"), item("Notes", "[0,0][2,2]")], ALLOW);
    assert.deepEqual(
      r.failures.map((i) => i.name),
      ["Notes"],
    );
  });

  void it("reports a stale entry when the defect is gone, and only for the same screen and kind", () => {
    assert.deepEqual(
      gate("home", "small", [], ALLOW).stale.map((e) => e.match),
      ["All"],
    );
    assert.deepEqual(gate("viewer", "small", [], ALLOW).stale, []);
    assert.deepEqual(gate("home", "unnamed", [], ALLOW).stale, []);
  });

  void it("matches an unnamed node by its bounds", () => {
    assert.deepEqual(gate("settings", "unnamed", [item("", "[1,1][2,2]")], ALLOW).failures, []);
    assert.equal(gate("settings", "unnamed", [item("", "[1,1][3,3]")], ALLOW).failures.length, 1);
  });

  void it("refuses an entry that names no filed finding", () => {
    assert.throws(() => gate("home", "small", [], [{ screen: "home", kind: "small", finding: "", match: "All" }]));
  });
});
