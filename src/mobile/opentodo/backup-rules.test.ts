import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  coversRequiredDomains,
  manifestLiteral,
  manifestResourceRef,
  parseExcludes,
  resourceFile,
} from "./backup-rules.js";

const manifest = [
  "      A: android:allowBackup(0x01010280)=false",
  "      A: android:dataExtractionRules(0x0101063a)=@0x7f0c0001",
  "      A: android:fullBackupContent(0x010104f6)=@0x7f0c0001",
].join("\n");

const rules = [
  "E: data-extraction-rules",
  "  E: cloud-backup",
  "    E: exclude (line=4)",
  '      A: domain="root"',
  '      A: path="."',
  "    E: exclude (line=5)",
  '      A: domain="sharedpref"',
  '      A: path="."',
  "  E: device-transfer",
  "    E: exclude (line=12)",
  '      A: domain="root"',
  '      A: path="."',
  "    E: exclude (line=13)",
  '      A: domain="sharedpref"',
  '      A: path="."',
].join("\n");

void describe("backup rules", () => {
  void it("reads the resource id of a rules attribute and a literal attribute", () => {
    assert.equal(manifestResourceRef(manifest, "dataExtractionRules"), "0x7f0c0001");
    assert.equal(manifestResourceRef(manifest, "fullBackupContent"), "0x7f0c0001");
    assert.equal(manifestLiteral(manifest, "allowBackup"), "false");
    assert.equal(manifestResourceRef(manifest, "networkSecurityConfig"), undefined);
  });

  void it("maps a resource id to its file path, and stops at the next resource", () => {
    const dump = [
      "resource 0x7f0c0001 xml/data_extraction_rules",
      "  (file) res/xml/aa.xml type=XML",
      "resource 0x7f0c0002 xml/other",
      "  (file) res/xml/bb.xml type=XML",
    ].join("\n");
    assert.equal(resourceFile(dump, "0x7f0c0001"), "res/xml/aa.xml");
    assert.equal(resourceFile(dump, "0x7f0c0009"), undefined);
  });

  void it("finds the file of an indented entry with a config line, and not the file of another id", () => {
    const dump = [
      "Package com.example",
      "  resource 0x7f100000 xml/data_extraction_rules",
      "    config (default)",
      "      () (file) res/xml/rules_obfuscated.xml type=XML",
      "  resource 0x7f100001 xml/other",
      "    () (file) res/xml/other.xml type=XML",
    ].join("\n");
    assert.equal(resourceFile(dump, "0x7f100000"), "res/xml/rules_obfuscated.xml");
    assert.equal(resourceFile(dump, "0x7f1000"), undefined);
  });

  void it("falls back to a line that names the id when the entry layout is different", () => {
    const dump = ["0x7f100000 xml/data_extraction_rules", "  (file) res/xml/rules_b.xml type=XML"].join("\n");
    assert.equal(resourceFile(dump, "0x7f100000"), "res/xml/rules_b.xml");
  });

  void it("parses the excludes of each section and checks the four required domains", () => {
    const ex = parseExcludes(rules);
    assert.equal(ex.length, 4);
    assert.equal(ex[0]?.section, "cloud-backup");
    assert.equal(coversRequiredDomains(ex), false);
    const full = [
      ...ex,
      { section: "cloud-backup" as const, domain: "database", path: "." },
      { section: "cloud-backup" as const, domain: "file", path: "." },
      { section: "device-transfer" as const, domain: "database", path: "." },
      { section: "device-transfer" as const, domain: "file", path: "." },
    ];
    assert.equal(coversRequiredDomains(full), true);
  });
});
