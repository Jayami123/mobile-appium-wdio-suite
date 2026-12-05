import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { selectPins } from "../../apks/select.js";
import { parsePins, verifyAgainstPin } from "../../apks/verify.js";
import { collectSecrets, harnessStateDir } from "../../fixtures/harness-seed.js";
import { parseVaultwardenSeed, readVaultwardenSeed } from "../../fixtures/product-seed.js";
import { redact, redactTokens } from "../../oracles/redact.js";
import { findSecretNames } from "../../oracles/secret-scan.js";
import { laneFromArgv, parseLane } from "../lane.js";
import { prepareDevice, type PrepareDeps } from "../prepare.js";
import type { Lane } from "../lane.js";

// The harness v0.6.17 seed shape (docs/adr/0011-vaultwarden-product.md, scripts/p3-seed-check.mjs). Placeholder values.
const PASSWORD = "placeholder-master-password-0123456789";
const SEED = {
  version: 1,
  product: "vaultwarden",
  baseUrl: "https://127.0.0.1:8449",
  publicUrl: "https://10.0.2.2:8449",
  account: { email: "qa-vault@p3.test", masterPassword: PASSWORD, kdf: { type: "pbkdf2", iterations: 600000 } },
  tls: { caCertPath: "/x/ca.crt", publicHttpsUrl: "https://10.0.2.2:8449", httpsPort: 8449 },
};

void describe("parseVaultwardenSeed", () => {
  void it("reads the https address, the account and the CA path", () => {
    const s = parseVaultwardenSeed(SEED);
    assert.equal(s.publicHttpsUrl, "https://10.0.2.2:8449");
    assert.equal(s.email, "qa-vault@p3.test");
    assert.equal(s.masterPassword, PASSWORD);
    assert.equal(s.caCertPath, "/x/ca.crt");
  });

  void it("names a missing field and never echoes the password", () => {
    assert.throws(() => parseVaultwardenSeed({ ...SEED, tls: undefined }), /tls/);
    assert.throws(
      () => parseVaultwardenSeed({ ...SEED, account: { email: "qa-vault@p3.test" } }),
      (e: Error) => /masterPassword/.test(e.message) && !e.message.includes("placeholder"),
    );
  });

  void it("reads the seed file under the harness state folder and checks product and version", () => {
    const root = mkdtempSync(join(tmpdir(), "p3-bw-seed-"));
    mkdirSync(harnessStateDir(root, "vaultwarden"), { recursive: true });
    const file = join(harnessStateDir(root, "vaultwarden"), "seed.json");
    writeFileSync(file, JSON.stringify(SEED));
    assert.equal(readVaultwardenSeed(root).email, "qa-vault@p3.test");
    writeFileSync(file, JSON.stringify({ ...SEED, product: "synapse" }));
    assert.throws(() => readVaultwardenSeed(root), /product must be vaultwarden/);
  });
});

void describe("collectSecrets for vaultwarden", () => {
  void it("returns the master password and nothing else", () => {
    const root = mkdtempSync(join(tmpdir(), "p3-bw-mask-"));
    mkdirSync(harnessStateDir(root, "vaultwarden"), { recursive: true });
    writeFileSync(join(harnessStateDir(root, "vaultwarden"), "seed.json"), JSON.stringify(SEED));
    assert.deepEqual(collectSecrets(root, "vaultwarden"), [
      { name: "VAULTWARDEN_ACCOUNT_MASTERPASSWORD", value: PASSWORD },
    ]);
  });
});

void describe("the bitwarden pin", () => {
  const pins = parsePins(readFileSync("apps/pins.json", "utf8"));

  void it("is selected by APKS_ONLY=bitwarden alone", () => {
    const picked = selectPins(pins, "bitwarden");
    assert.equal(picked.length, 1);
    assert.equal(picked[0]?.assetName, "com.x8bit.bitwarden-fdroid.apk");
  });

  void it("is consistent: https url on the release of its tag, sha256 equal to the digest, a size", () => {
    const pin = selectPins(pins, "bitwarden")[0];
    assert.ok(pin !== undefined);
    assert.ok(pin.downloadUrl.startsWith(`${pin.sourceRepo}/releases/download/${pin.tag}/`));
    assert.ok(pin.downloadUrl.endsWith(`/${pin.assetName}`));
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
    assert.equal(pin.githubDigest, `sha256:${pin.sha256}`);
    assert.ok(pin.size > 0);
    assert.deepEqual(verifyAgainstPin(pin, pin.size, pin.sha256), { ok: true });
    assert.deepEqual(verifyAgainstPin(pin, pin.size + 1, pin.sha256), { ok: false, reason: "size-mismatch" });
    assert.deepEqual(verifyAgainstPin(pin, pin.size, "0".repeat(64)), { ok: false, reason: "sha256-mismatch" });
  });
});

void describe("the bitwarden lane", () => {
  void it("is selected by --suite bw and parsed by name", () => {
    assert.equal(laneFromArgv(["wdio", "run", "wdio.conf.ts", "--suite", "bw"]), "bitwarden");
    assert.equal(parseLane("bitwarden"), "bitwarden");
  });

  void it("installs the user CA, reading the path for its own lane", async () => {
    const seen: string[] = [];
    const deps: PrepareDeps = {
      disableImePrompt: () => Promise.resolve(void seen.push("ime")),
      caCertPath: (lane: Lane) => `/ca-of-${lane}.crt`,
      installCa: (path) => Promise.resolve(void seen.push(`ca ${path}`)),
      ensureRoot: () => Promise.resolve(void seen.push("root")),
    };
    await prepareDevice("bitwarden", () => undefined, deps);
    // installUserCa runs adb root itself, so the lane must not also call ensureRoot (one adb root per lane).
    assert.deepEqual(seen, ["ime", "ca /ca-of-bitwarden.crt"]);
  });
});

void describe("G4 redaction and the scan canary", () => {
  const secrets = [{ name: "VAULTWARDEN_ACCOUNT_MASTERPASSWORD", value: PASSWORD }];
  // The shape of an Appium server log line for `mobile: type` and of a page dump that holds the typed text.
  const appiumLog = `[HTTP] --> POST /session/abc/execute/sync {"script":"mobile: type","args":[{"text":"${PASSWORD}"}]}\n`;
  const dump = `<node class="android.widget.EditText" password="true" text="${PASSWORD}" />`;

  void it("canary: the scan finds the password in a fixture dump and in a fixture Appium log", () => {
    assert.deepEqual(findSecretNames(Buffer.from(dump), secrets), ["VAULTWARDEN_ACCOUNT_MASTERPASSWORD"]);
    assert.deepEqual(findSecretNames(Buffer.from(appiumLog), secrets), ["VAULTWARDEN_ACCOUNT_MASTERPASSWORD"]);
  });

  void it("the redaction removes every occurrence, and the scan is clean afterwards", () => {
    const text = appiumLog + appiumLog + dump;
    const out = redact(Buffer.from(text), secrets);
    assert.deepEqual(out.names, ["VAULTWARDEN_ACCOUNT_MASTERPASSWORD"]);
    assert.equal(out.bytes.includes(Buffer.from(PASSWORD)), false);
    assert.deepEqual(findSecretNames(out.bytes, secrets), []);
    assert.equal(redactTokens(out.bytes.toString("utf8")).count, 0);
  });
});
