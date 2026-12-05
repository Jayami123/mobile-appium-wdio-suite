export type Lane = "elementx" | "opentodo";

const SUITES: Readonly<Record<string, Lane>> = { "discovery-ex": "elementx", "discovery-ot": "opentodo" };

/** The lane named by `--suite` on the command line. Undefined when no known suite is given. */
export function laneFromArgv(argv: readonly string[]): Lane | undefined {
  const index = argv.indexOf("--suite");
  const name = index === -1 ? undefined : argv[index + 1];
  return name === undefined ? undefined : SUITES[name];
}

export function parseLane(value: string | undefined): Lane | undefined {
  return value === "elementx" || value === "opentodo" ? value : undefined;
}
