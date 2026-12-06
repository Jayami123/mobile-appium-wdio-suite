import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { addressText, exposedListeners, isLoopbackOrAny, offDeviceRows, parseProcNet } from "./sockets.js";

const TCP = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000 10141        0 12345 1 0000000000000000 100 0 0 10 0
   1: 0F02000A:C350 0101A8C0:01BB 01 00000000:00000000 00:00000000 00000000 10141        0 23456 1 0000000000000000 100 0 0 10 0
   2: 0F02000A:C351 0100007F:1F90 01 00000000:00000000 00:00000000 00000000 10200        0 34567 1 0000000000000000 100 0 0 10 0
`;
const TCP6 = `  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000000000000000000001000000:1F91 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000 10141        0 1 1 0
   1: 0000000000000000FFFF00000F02000A:C352 0000000000000000FFFF00000100007F:1F90 01 00000000:00000000 00:00000000 00000000 10141        0 2 1 0
`;

void describe("proc net readers", () => {
  const rows = [...parseProcNet("tcp", TCP), ...parseProcNet("tcp6", TCP6)];

  void it("parses rows and prints addresses", () => {
    assert.equal(rows.length, 5);
    assert.equal(addressText("0100007F:1F90"), "127.0.0.1:8080");
    assert.equal(addressText("0F02000A:C350"), "10.0.2.15:50000");
    assert.equal(addressText("0000000000000000FFFF00000100007F:1F90"), "::ffff:127.0.0.1:8080");
    assert.equal(addressText("00000000000000000000000001000000:1F91"), "::1:8081");
  });

  void it("finds a real connection of the uid and ignores loopback and other uids", () => {
    const off = offDeviceRows(rows, 10141);
    assert.equal(off.length, 1);
    assert.equal(off[0]?.remote, "0101A8C0:01BB");
    assert.deepEqual(offDeviceRows(rows, 10200), []);
  });

  void it("lists listeners bound off loopback", () => {
    assert.deepEqual(
      exposedListeners(rows, 10141).map((r) => r.local),
      ["0F02000A:C350", "0000000000000000FFFF00000F02000A:C352"],
    );
  });

  void it("counts an unreadable address as non-loopback (the cautious answer)", () => {
    assert.equal(isLoopbackOrAny("garbage"), false);
    assert.equal(isLoopbackOrAny("00000000:0000"), true);
    assert.deepEqual(parseProcNet("tcp", ""), []);
  });
});
