import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { backupDisabled, packageFlags, packageUserId, requestedPermissions } from "./package-dump.js";

const DUMP = `Packages:
  Package [com.example.app] (abc):
    userId=10141
    flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]
    requested permissions:
      android.permission.RECORD_AUDIO
      android.permission.VIBRATE
    install permissions:
      android.permission.FOREGROUND_SERVICE: granted=true
    User 0: ceDataInode=1 installed=true
      runtime permissions:
        android.permission.RECORD_AUDIO: granted=false, flags=[ USER_SENSITIVE_WHEN_GRANTED]
`;

void describe("package dump readers", () => {
  void it("reads requested permissions, flags and the uid", () => {
    assert.deepEqual(requestedPermissions(DUMP), ["android.permission.RECORD_AUDIO", "android.permission.VIBRATE"]);
    assert.deepEqual(packageFlags(DUMP), ["HAS_CODE", "ALLOW_CLEAR_USER_DATA"]);
    assert.equal(packageUserId(DUMP), 10141);
  });

  void it("says backup is off only when flags exist and carry no ALLOW_BACKUP, and unknown without flags", () => {
    assert.equal(backupDisabled(DUMP), true);
    assert.equal(backupDisabled(DUMP.replace("HAS_CODE", "HAS_CODE ALLOW_BACKUP")), false);
    assert.equal(backupDisabled("nothing"), undefined);
    assert.deepEqual(requestedPermissions("nothing"), []);
    assert.equal(packageUserId("nothing"), undefined);
  });
});
