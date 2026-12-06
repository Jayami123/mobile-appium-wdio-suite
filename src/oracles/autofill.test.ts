import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  autofillGetArgs,
  autofillPutArgs,
  autofillResetArgs,
  parseAutofillDump,
  parseAutofillSetting,
} from "./autofill.js";

// Excerpt from the probe run 47673265017 (05-autofill.txt), `dumpsys autofill` with a service set and no field focused.
const DUMP = `Name resolver: SecureSettingsServiceNamer: prop=autofill_service
    0: defaultService=com.p3probe.fixture/.FixtureAutofillService
Users disabled by restriction: {}
Cached services: 1
Service at 0: 
    User: 0
    Service Label: P3 probe fixture
    Target SDK: 34
    Setup complete: true
    Service UID: 10141

    Last prune: 0
    No sessions
    Clients: N/A
Autofill UI
  Night mode: false
  showsFillUi: false
  showsSaveUi: false
`;

const DUMP_UNSET = `Name resolver: SecureSettingsServiceNamer: prop=autofill_service
    0: defaultService=null
Cached services: 0
`;

void describe("parseAutofillSetting", () => {
  void it("reads a service component", () => {
    assert.deepEqual(parseAutofillSetting("com.p3probe.fixture/.FixtureAutofillService\n"), {
      kind: "service",
      component: "com.p3probe.fixture/.FixtureAutofillService",
    });
  });
  void it("treats null and empty as unset", () => {
    assert.deepEqual(parseAutofillSetting("null\n"), { kind: "unset" });
    assert.deepEqual(parseAutofillSetting(""), { kind: "unset" });
  });
});

void describe("autofill argument lists", () => {
  void it("builds put, get and reset", () => {
    assert.deepEqual(autofillPutArgs("com.p3probe.fixture/.FixtureAutofillService"), [
      "shell",
      "settings",
      "put",
      "secure",
      "autofill_service",
      "com.p3probe.fixture/.FixtureAutofillService",
    ]);
    assert.deepEqual(autofillGetArgs(), ["shell", "settings", "get", "secure", "autofill_service"]);
    assert.deepEqual(autofillResetArgs(), ["shell", "settings", "put", "secure", "autofill_service", "null"]);
  });
  void it("refuses a component that is not pkg/class", () => {
    assert.throws(() => autofillPutArgs("com.x; reboot"), /pkg\/\.Class/);
    assert.throws(() => autofillPutArgs("com.x"), /pkg\/\.Class/);
  });
});

void describe("parseAutofillDump", () => {
  void it("reads the service, UID, no sessions and showsFillUi from the real dump", () => {
    assert.deepEqual(parseAutofillDump(DUMP), {
      defaultService: "com.p3probe.fixture/.FixtureAutofillService",
      serviceAtZero: true,
      serviceUid: 10141,
      noSessions: true,
      showsFillUi: false,
    });
  });
  void it("reports an unset service as null", () => {
    assert.deepEqual(parseAutofillDump(DUMP_UNSET), {
      defaultService: null,
      serviceAtZero: false,
      serviceUid: null,
      noSessions: false,
      showsFillUi: null,
    });
  });
});
