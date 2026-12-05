/** Pure helpers for what the CI job log and the step summary show after a run. */

export function tailLines(text: string, count: number): string {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  return lines.slice(-count).join("\n");
}

/** The last `step: <name>` line of the action log, without the prefix. */
export function lastStep(actionLog: string): string | undefined {
  const steps = actionLog.split(/\r?\n/).filter((line) => line.startsWith("step: "));
  return steps.at(-1)?.slice("step: ".length);
}

export interface SummaryInput {
  readonly lane: string;
  readonly exitCode: number;
  readonly actionLog: string;
  readonly artifactName: string;
  readonly lines?: number;
}

export function buildSummary(input: SummaryInput): string {
  const outcome = input.exitCode === 0 ? "runner exit 0" : `runner exit ${String(input.exitCode)}`;
  const step = lastStep(input.actionLog) ?? "none logged";
  const tail = tailLines(input.actionLog, input.lines ?? 25);
  return [
    `### ${input.lane}: ${outcome}`,
    "",
    `- ${input.exitCode === 0 ? "Last step" : "Failing step"}: ${step}`,
    `- Artifact: \`${input.artifactName}\``,
    "",
    "```text",
    tail.replace(/```/g, "'''"),
    "```",
    "",
  ].join("\n");
}
