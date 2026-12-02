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

void describe("airplaneCommand", () => {
  void it("builds the enable and disable forms of the proven connectivity command", () => {
    assert.equal(airplaneCommand(true), "cmd connectivity airplane-mode enable");
    assert.equal(airplaneCommand(false), "cmd connectivity airplane-mode disable");
  });
});

void describe("guest status probe", () => {
  void it("prints the full response and the exit code", () => {
    const cmd = guestStatusCommand(8080);
    assert.match(cmd, /nc -w 8 10\.0\.2\.2 8080; echo EXIT=\$\?$/);
    assert.match(cmd, /Host: 10\.0\.2\.2:8080/);
  });

  void it("reports reachable with the HTTP status when EXIT=0 and a status line is present", () => {
    const out = "HTTP/1.1 200 OK\r\nDate: x\r\n\r\n{}EXIT=0\n";
    assert.deepEqual(parseGuestStatus(out), { reachable: true, httpStatus: 200 });
  });

  void it("reports a cut path (EXIT=1, no status line) as unreachable", () => {
    assert.deepEqual(parseGuestStatus("EXIT=1\n"), { reachable: false, httpStatus: null });
  });

  void it("does not call an empty answer reachable", () => {
    assert.deepEqual(parseGuestStatus(""), { reachable: false, httpStatus: null });
  });

  void it("reports an injected 503 as reachable with status 503 (the proxy answered)", () => {
    assert.deepEqual(parseGuestStatus("HTTP/1.1 503 Service Unavailable\r\n\r\nEXIT=0\n"), {
      reachable: true,
      httpStatus: 503,
    });
  });
});

void describe("speedCommand", () => {
  void it("builds the host-side emulator console command for each profile", () => {
    assert.deepEqual(speedCommand("gsm"), ["emu", "network", "speed", "gsm"]);
    assert.deepEqual(speedCommand("full"), ["emu", "network", "speed", "full"]);
  });
});

void describe("doze state parsing", () => {
  void it("reads IDLE and ACTIVE as printed by dumpsys deviceidle get deep", () => {
    assert.equal(parseDeepState("IDLE\n"), "IDLE");
    assert.equal(parseDeepState("ACTIVE\n"), "ACTIVE");
  });

  void it("refuses any other output instead of guessing", () => {
    assert.throws(() => parseDeepState("Unable to go deep idle; not enabled"));
  });

  void it("names the get command used", () => {
    assert.equal(DOZE_GET_DEEP, "dumpsys deviceidle get deep");
  });
});

void describe("standby bucket", () => {
  void it("parses a bucket number and refuses anything else", () => {
    assert.equal(parseStandbyBucket("5\n"), 5);
    assert.throws(() => parseStandbyBucket("bucket: five"));
  });
});
