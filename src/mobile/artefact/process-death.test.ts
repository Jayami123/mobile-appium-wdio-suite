import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  classifyKillWindow,
  isAlive,
  killApp,
  pidOf,
  probeProcess,
  ProcessProbeError,
  signatureCommand,
  Timeline,
  type Sample,
} from "./process-death.js";

const at = (t: number, sig: string): Sample => ({ t, sig });

void describe("classifyKillWindow", () => {
  void it("is inside when the change straddles the kill", () => {
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "a"), at(200, "b")], 150), "inside");
  });

  void it("is inside when the file was still changing right up to the kill", () => {
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "b"), at(200, "b")], 150), "inside");
  });

  void it("is outside when both sides are stable", () => {
    assert.equal(classifyKillWindow([at(0, "b"), at(100, "b"), at(200, "b"), at(300, "b")], 250), "outside");
  });

  void it("is outside when the evidence is thin, the kill is outside the samples, or a sample is unreadable", () => {
    assert.equal(classifyKillWindow([], 5), "outside");
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "b")], 50), "outside");
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "b"), at(200, "c")], 500), "outside");
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "b"), at(200, "c")], -5), "outside");
    assert.equal(classifyKillWindow([at(0, "a"), at(100, "unreadable"), at(200, "c")], 150), "outside");
  });
});

void describe("signatureCommand", () => {
  void it("prints a size and a digest prefix for a file, and sizes for a directory", () => {
    const command = signatureCommand(["/sdcard/Download/p3af-1-x.docx", "/data/data/com.example/files/Documents/"]);
    assert.match(command, /sha256sum '\/sdcard\/Download\/p3af-1-x\.docx' \| cut -c1-16/);
    assert.match(command, /find '\/data\/data\/com\.example\/files\/Documents' -type f -exec stat -c '%n %s' \{\} \+/);
    assert.throws(() => signatureCommand(["/sdcard/a'b"]));
  });
});

void describe("Timeline", () => {
  /** Runs a timeline whose fake sampler returns `sigs` in order; resolves once the last one was sampled. */
  async function run(sigs: readonly (string | Error)[]): Promise<Timeline> {
    let clock = 0;
    let index = 0;
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const timeline = new Timeline(
      () => {
        const next = sigs[index++];
        if (index >= sigs.length) finish();
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next ?? "");
      },
      ["/sdcard/x"],
      100,
      () => clock,
      (ms) => {
        clock += ms;
        return Promise.resolve();
      },
    );
    timeline.start();
    timeline.mark("leave");
    await done;
    await timeline.stop();
    return timeline;
  }

  void it("samples until stopped, records marks, and lists distinct states in order", async () => {
    const timeline = await run(["a", "a", "b", "b", "c"]);
    assert.ok(timeline.samples.length >= 5);
    assert.deepEqual(
      timeline.changes().map((c) => c.sig),
      ["a", "b", "c"],
    );
    assert.equal(timeline.marks[0]?.label, "leave");
  });

  void it("records a failed sample as unreadable instead of throwing", async () => {
    const timeline = await run([new Error("adb"), "ok"]);
    assert.equal(timeline.samples[0]?.sig, "unreadable");
  });
});

void describe("killApp and pidOf", () => {
  void it("uses kill -9 or force-stop and returns the time of the kill", async () => {
    const seen: string[] = [];
    const sh = (c: string): Promise<string> => {
      seen.push(c);
      return Promise.resolve("");
    };
    assert.equal(await killApp(sh, "com.chethan616.clearpdf", "kill-9", () => 42), 42);
    await killApp(sh, "com.chethan616.clearpdf", "force-stop", () => 43);
    assert.deepEqual(seen, ["kill -9 $(pidof com.chethan616.clearpdf)", "am force-stop com.chethan616.clearpdf"]);
    await assert.rejects(killApp(sh, "x; reboot", "kill-9"));
  });

  void it("reads a pid on exit 0 and undefined on exit 1", async () => {
    const seen: string[] = [];
    assert.equal(await pidOf((c) => (seen.push(c), Promise.resolve("1234\nexit=0\n")), "a.b"), 1234);
    assert.deepEqual(seen, ['pidof a.b; echo "exit=$?"']);
    assert.equal(await pidOf(() => Promise.resolve("exit=1\n"), "a.b"), undefined);
  });
});

void describe("probeProcess and isAlive: pidof exit 0, 1 and any other", () => {
  void it("exit 0 with a pid is alive, exit 1 is gone", async () => {
    assert.deepEqual(await probeProcess(() => Promise.resolve("2757\nexit=0"), "com.a.b"), { alive: true, pid: 2757 });
    assert.deepEqual(await probeProcess(() => Promise.resolve("exit=1"), "com.a.b"), { alive: false });
    assert.equal(await isAlive(() => Promise.resolve("42\nexit=0\n"), "com.a.b"), true);
    assert.equal(await isAlive(() => Promise.resolve("exit=1\n"), "com.a.b"), false);
  });

  void it("any other exit is an error and is never read as gone", async () => {
    for (const code of ["2", "127", "126", "255"]) {
      await assert.rejects(
        isAlive(() => Promise.resolve(`exit=${code}`), "com.a.b"),
        (e: unknown) => e instanceof ProcessProbeError && new RegExp(`exited ${code}`).test(e.message),
      );
    }
  });

  void it("output without a status, an exit 0 without a pid, and a bad package name are errors", async () => {
    await assert.rejects(
      isAlive(() => Promise.resolve(""), "com.a.b"),
      ProcessProbeError,
    );
    await assert.rejects(
      isAlive(() => Promise.resolve("1234"), "com.a.b"),
      /no exit status/,
    );
    await assert.rejects(
      isAlive(() => Promise.resolve("exit=0"), "com.a.b"),
      /no pid/,
    );
    await assert.rejects(
      isAlive(() => Promise.resolve("exit=1"), "a b; reboot"),
      /bad package name/,
    );
  });
});
