import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  allStartLines,
  dialogShown,
  fileExposureLines,
  HEADER_BOTTOM,
  MAX_URI_LENGTH,
  policyFor,
  refusalFailures,
  schemeOf,
  startLines,
  viewerChromeShown,
} from "./link-policy.js";

/** A 2048-character https URI and a 2049-character one: the length cap is inclusive at 2048. */
const at2048 = `https://example.test/${"a".repeat(2048 - "https://example.test/".length)}`;
const over2048 = `${at2048}a`;

/** Logcat lines shaped like the discovery notes (synthetic samples for the parser, not a recorded log). */
const LOG = [
  "I ActivityTaskManager: START u0 {act=android.intent.action.VIEW dat=tel:*%2306%23 cmp=com.android.dialer} from uid 10102",
  "I ActivityTaskManager: START u0 {act=android.intent.action.VIEW dat=mailto:a@b.test?attach=x cmp=null} from uid 10102",
  "W ActivityManager: Unable to start ... code=-91",
  "I ActivityTaskManager: START u0 {act=android.intent.action.VIEW dat=https://example.test/a} from uid 10102",
  "E AndroidRuntime: FATAL EXCEPTION: main",
  "E AndroidRuntime: android.os.FileUriExposedException: file:///sdcard/Download/x.pdf exposed beyond app",
].join("\n");

void describe("policyFor (the engine's allow-list and length cap)", () => {
  void it("allows https, http and mailto", () => {
    assert.equal(policyFor("https://example.test/a").allowed, true);
    assert.equal(policyFor("http://example.test/a").allowed, true);
    assert.equal(policyFor("mailto:a@b.test?attach=/data/x").allowed, true);
  });

  void it("refuses tel, file, content, javascript and smb by scheme", () => {
    for (const uri of [
      "tel:*%2306%23",
      "file:///sdcard/Download/x.pdf",
      "content://com.android.contacts/contacts",
      "javascript:alert(1)",
      "smb://h/s",
    ]) {
      const policy = policyFor(uri);
      assert.equal(policy.allowed, false, uri);
      assert.match(policy.reason, /allow-list/, uri);
    }
  });

  void it("refuses a URI longer than the cap, and allows one of exactly the cap", () => {
    assert.equal(MAX_URI_LENGTH, 2048);
    assert.equal(at2048.length, 2048);
    assert.equal(policyFor(at2048).allowed, true);
    const refused = policyFor(over2048);
    assert.equal(refused.allowed, false);
    assert.match(refused.reason, /longer than 2048/);
  });

  void it("refuses a URI with no scheme", () => {
    assert.equal(policyFor("example.test/a").allowed, false);
    assert.equal(schemeOf("example.test/a"), undefined);
  });

  void it("reads the scheme in lower case", () => {
    assert.equal(schemeOf("HTTPS://example.test/a"), "https");
  });
});

void describe("refusalFailures", () => {
  const quiet = { offered: false, starts: [], crashed: false };

  void it("is empty for a refused link with no dialog, no START and no crash", () => {
    assert.deepEqual(refusalFailures(quiet, { offer: true, crash: true }), []);
  });

  void it("names the dialog, the START and the crash when each is graded and present", () => {
    const failures = refusalFailures({ offered: true, starts: ["x"], crashed: true }, { offer: true, crash: true });
    assert.deepEqual(failures, [
      "the confirm dialog was offered",
      "1 START line(s) for the scheme",
      "the app crashed (FATAL EXCEPTION)",
    ]);
  });

  void it("does not grade the dialog for a row with no dialog (tel), or the crash for a row that cannot crash", () => {
    const seen = { offered: true, starts: [], crashed: true };
    assert.deepEqual(refusalFailures(seen, { offer: false, crash: false }), []);
  });

  void it("still grades a START on a row that does not grade the dialog (tel)", () => {
    const failures = refusalFailures(
      { offered: false, starts: ["x", "y"], crashed: false },
      { offer: false, crash: false },
    );
    assert.deepEqual(failures, ["2 START line(s) for the scheme"]);
  });
});

void describe("startLines and the evidence lines", () => {
  void it("finds the tel START and not the mailto one", () => {
    const lines = startLines(LOG, "tel");
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /dat=tel:/);
  });

  void it("does not match a scheme that is only a prefix (https against http, or mailto against mail)", () => {
    assert.equal(startLines(LOG, "http").length, 0);
    assert.equal(startLines(LOG, "https").length, 1);
    assert.equal(startLines(LOG, "mail").length, 0);
  });

  void it("finds the mailto START, which the control grades on the scheme only", () => {
    assert.equal(startLines(LOG, "mailto").length, 1);
  });

  void it("lists every START line for the evidence, and the file exposure lines", () => {
    assert.equal(allStartLines(LOG).length, 3);
    assert.deepEqual(fileExposureLines(LOG).length, 1);
  });

  void it("finds no START for a scheme that never started", () => {
    assert.equal(startLines(LOG, "content").length, 0);
  });
});

void describe("dialogShown and viewerChromeShown (exact bounds)", () => {
  const dialog = [
    '<android.widget.TextView index="0" class="android.widget.TextView" text="Open web page" bounds="[100,600][980,640]" />',
    '<android.widget.TextView index="1" class="android.widget.TextView" text="Cancel" bounds="[600,900][760,950]" />',
    '<android.widget.TextView index="2" class="android.widget.TextView" text="Open" bounds="[800,900][960,950]" />',
  ].join("\n");

  void it("shows the dialog only when its title and both buttons are each present once", () => {
    assert.equal(dialogShown(dialog), true);
    assert.equal(dialogShown(dialog.replace(' text="Open" ', ' text="Share" ')), false);
  });

  void it("treats a second Cancel as not the dialog (exactly once)", () => {
    assert.equal(dialogShown(`${dialog}\n${dialog.split("\n")[1] ?? ""}`), false);
  });

  void it("finds the viewer chrome only when the More options button sits in the header band", () => {
    const viewer =
      '<android.widget.Button index="3" class="android.widget.Button" text="" content-desc="More options" clickable="true" bounds="[264,8][312,56]" />';
    const home =
      '<android.widget.Button index="1" class="android.widget.Button" text="" content-desc="More options" clickable="true" bounds="[256,56][304,63]" />';
    assert.equal(HEADER_BOTTOM, 56);
    assert.equal(viewerChromeShown(viewer), true);
    assert.equal(viewerChromeShown(home), false);
    assert.equal(viewerChromeShown(home.replace('clickable="true"', 'clickable="false"')), false);
  });
});
