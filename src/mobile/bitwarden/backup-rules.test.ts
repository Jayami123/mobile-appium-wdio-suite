import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { manifestResourceRef, parseExcludes, REQUIRED_DOMAINS, resourceFile, sectionCoverage } from "./backup-rules.js";

/** The two application attributes, as the recorded manifest dump of run 47753643445 prints them (bw10, manifest-xmltree.txt). */
const MANIFEST = `      E: application (line=79)
        A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
        A: http://schemas.android.com/apk/res/android:fullBackupContent(0x010104eb)=@0x7f130004
        A: http://schemas.android.com/apk/res/android:dataExtractionRules(0x0101063e)=@0x7f130005
`;

/** A rules file in the same attribute style: an element, then its attributes, then its children (the layout of parseExcludes). */
function rulesFile(root: string, sections: Record<string, readonly string[]>): string {
  const lines = [`E: ${root} (line=2)`];
  for (const [section, domains] of Object.entries(sections)) {
    lines.push(`  E: ${section} (line=3)`);
    for (const domain of domains) {
      lines.push(`    E: exclude (line=4)`);
      lines.push(`      A: domain(0x01010000)="${domain}"`);
      lines.push(`      A: path(0x01010001)="."`);
    }
  }
  return lines.join("\n");
}

void describe("manifestResourceRef", () => {
  void it("reads the resource id of each rule attribute as recorded", () => {
    assert.equal(manifestResourceRef(MANIFEST, "dataExtractionRules"), "0x7f130005");
    assert.equal(manifestResourceRef(MANIFEST, "fullBackupContent"), "0x7f130004");
  });

  void it("is undefined when the attribute is absent or holds a literal", () => {
    assert.equal(manifestResourceRef(MANIFEST, "backupAgent"), undefined);
    assert.equal(
      manifestResourceRef(
        `A: http://schemas.android.com/apk/res/android:dataExtractionRules(0x0101063e)="x.xml"`,
        "dataExtractionRules",
      ),
      undefined,
    );
  });
});

void describe("resourceFile", () => {
  void it("returns the file of the entry that holds the id, and nothing for an unknown id", () => {
    const dump = [
      "Resource table:",
      "resource 0x7f130004 xml/backup_rules",
      "    (file) res/Ab.xml type=XML",
      "resource 0x7f130005 xml/data_extraction_rules",
      "    (file) res/Cd.xml type=XML",
    ].join("\n");
    assert.equal(resourceFile(dump, "0x7f130005"), "res/Cd.xml");
    assert.equal(resourceFile(dump, "0x7f130004"), "res/Ab.xml");
    assert.equal(resourceFile(dump, "0x7f139999"), undefined);
  });
});

void describe("parseExcludes and sectionCoverage", () => {
  const all = [
    "sharedpref",
    "device_sharedpref",
    "file",
    "device_file",
    "database",
    "device_database",
    "external",
    "root",
    "device_root",
  ];

  void it("names all nine domains in both sections of a data-extraction file, and each section covers the list", () => {
    const xml = rulesFile("data-extraction-rules", { "cloud-backup": all, "device-transfer": all });
    const excludes = parseExcludes(xml);
    assert.equal(excludes.length, 18);
    assert.deepEqual(REQUIRED_DOMAINS, all);
    assert.equal(sectionCoverage(excludes, "cloud-backup").covered, true);
    assert.equal(sectionCoverage(excludes, "device-transfer").covered, true);
  });

  void it("names the missing domain of a section that does not cover the list", () => {
    const without = all.filter((d) => d !== "device_root");
    const excludes = parseExcludes(
      rulesFile("data-extraction-rules", { "cloud-backup": all, "device-transfer": without }),
    );
    const coverage = sectionCoverage(excludes, "device-transfer");
    assert.equal(coverage.covered, false);
    assert.deepEqual(coverage.missing, ["device_root"]);
  });

  void it("reads the root of a full-backup file as its section", () => {
    const excludes = all.map(
      (d) => `  E: exclude (line=3)\n    A: domain(0x01010000)="${d}"\n    A: path(0x01010001)="."`,
    );
    const xml = ["E: full-backup-content (line=2)", ...excludes].join("\n");
    assert.equal(sectionCoverage(parseExcludes(xml), "full-backup-content").covered, true);
  });

  void it("does not count an exclude with a path other than the root", () => {
    const xml = rulesFile("data-extraction-rules", { "cloud-backup": all.map((d) => d) }).replace(
      'A: path(0x01010001)="."',
      'A: path(0x01010001)="sub"',
    );
    assert.equal(sectionCoverage(parseExcludes(xml), "cloud-backup").covered, false);
  });
});
