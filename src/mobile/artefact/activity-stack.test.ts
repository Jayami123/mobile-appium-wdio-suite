import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { findActivities, historyActivities, resumedActivity, sameClass } from "./activity-stack.js";

/** Trimmed from run 47637318033, `h3b-stack-after-choose.txt` and `h3b-stack-after-back.txt`. */
const CHOOSE = `  * Task{599f784 #11 type=standard A=10072:com.android.documentsui U=0 visible=true sz=2}
    mLastPausedActivity: ActivityRecord{752f40c u0 com.android.intentresolver/.ChooserActivity t-1 f}}
    topResumedActivity=ActivityRecord{d724d74 u0 com.chethan616.clearpdf/.preview.QuickPreviewActivity t11}
    * Hist  #1: ActivityRecord{d724d74 u0 com.chethan616.clearpdf/.preview.QuickPreviewActivity t11}
    * Hist  #0: ActivityRecord{ed07997 u0 com.android.documentsui/.files.FilesActivity t11}
  * Task{47a5146 #10 type=standard A=10141:com.chethan616.clearpdf U=0 visible=false sz=1}
    * Hist  #0: ActivityRecord{8eaf921 u0 com.chethan616.clearpdf/.MainActivity t10}
  ResumedActivity: ActivityRecord{d724d74 u0 com.chethan616.clearpdf/.preview.QuickPreviewActivity t11}
`;
const BACK = CHOOSE.split("\n")
  .filter((l) => !l.includes("Hist  #1:"))
  .map((l) =>
    l.trimStart().startsWith("ResumedActivity:")
      ? "  ResumedActivity: ActivityRecord{ed07997 u0 com.android.documentsui/.files.FilesActivity t11}"
      : l,
  )
  .join("\n");

void describe("activity stack readers", () => {
  void it("reads the resumed activity and the task of each history record", () => {
    assert.deepEqual(resumedActivity(CHOOSE), {
      pkg: "com.chethan616.clearpdf",
      cls: ".preview.QuickPreviewActivity",
      task: 11,
    });
    const hist = historyActivities(CHOOSE);
    assert.equal(hist.length, 3);
    assert.deepEqual(
      findActivities(CHOOSE, "QuickPreviewActivity").map((a) => a.task),
      [11],
    );
    assert.deepEqual(
      findActivities(CHOOSE, "FilesActivity").map((a) => a.task),
      [11],
    );
    assert.deepEqual(
      findActivities(CHOOSE, "MainActivity").map((a) => a.task),
      [10],
    );
  });

  void it("sees the caller restored and the preview gone after Back", () => {
    assert.equal(sameClass(resumedActivity(BACK), ".files.FilesActivity"), true);
    assert.equal(sameClass(resumedActivity(BACK), "QuickPreviewActivity"), false);
  });

  void it("says undefined for text without a resumed line", () => {
    assert.equal(resumedActivity("nothing"), undefined);
    assert.deepEqual(historyActivities(""), []);
  });
});
