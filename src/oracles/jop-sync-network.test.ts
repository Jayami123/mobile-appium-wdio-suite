import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  airplaneCommand,
  guestStatusCommand,
  parseDeepState,
  parseGuestStatus,
  parseStandbyBucket,
  speedCommand,
  DOZE_GET_DEEP,
} from "./jop-sync-network.js";

describe("airplaneCommand", () => {
  it("builds the enable and disable forms of the proven connectivity command", () => {
    assert.equal(airplaneCommand(true), "cmd connectivity airplane-mode enable");
    assert.equal(airplaneCommand(false), "cmd connectivity airplane-mode disable");
  });
});

describe("guest status probe", () => {
  it("prints the full response and the exit code", () => {
    const cmd = guestStatusCommand(8080);
    assert.match(cmd, /nc -w 8 10\.0\.2\.2 8080; echo EXIT=\$\?$/);
    assert.match(cmd, /Host: 10\.0\.2\.2:8080/);
  });

  it("reports reachable with the HTTP status when EXIT=0 and a status line is present", () => {
    const out = "HTTP/1.1 200 OK\r\nDate: x\r\n\r\n{}EXIT=0\n";
    assert.deepEqual(parseGuestStatus(out), { reachable: true, httpStatus: 200 });
  });

  it("reports a cut path (EXIT=1, no status line) as unreachable", () => {
    assert.deepEqual(parseGuestStatus("EXIT=1\n"), { reachable: false, httpStatus: null });
  });

  it("does not call an empty answer reachable", () => {
    assert.deepEqual(parseGuestStatus(""), { reachable: false, httpStatus: null });
  });

  it("reports an injected 503 as reachable with status 503 (the proxy answered)", () => {
    assert.deepEqual(parseGuestStatus("HTTP/1.1 503 Service Unavailable\r\n\r\nEXIT=0\n"), { reachable: true, httpStatus: 503 });
  });
});

describe("speedCommand", () => {
  it("builds the host-side emulator console command for each profile", () => {
    assert.deepEqual(speedCommand("gsm"), ["emu", "network", "speed", "gsm"]);
    assert.deepEqual(speedCommand("full"), ["emu", "network", "speed", "full"]);
  });
});

describe("doze state parsing", () => {
  it("reads IDLE and ACTIVE as printed by dumpsys deviceidle get deep", () => {
    assert.equal(parseDeepState("IDLE\n"), "IDLE");
    assert.equal(parseDeepState("ACTIVE\n"), "ACTIVE");
  });

  it("refuses any other output instead of guessing", () => {
    assert.throws(() => parseDeepState("Unable to go deep idle; not enabled"));
  });

  it("names the get command used", () => {
    assert.equal(DOZE_GET_DEEP, "dumpsys deviceidle get deep");
  });
});

describe("standby bucket", () => {
  it("parses a bucket number and refuses anything else", () => {
    assert.equal(parseStandbyBucket("5\n"), 5);
    assert.throws(() => parseStandbyBucket("bucket: five"));
  });
});
