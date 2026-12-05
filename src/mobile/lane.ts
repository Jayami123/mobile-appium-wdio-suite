export type Lane = "elementx" | "opentodo" | "artefact" | "bitwarden";

const SUITES: Readonly<Record<string, Lane>> = {
  ex: "elementx",
  ot: "opentodo",
  af: "artefact",
  bw: "bitwarden",
};

/** The lane named by `--suite` on the command line. Undefined when no known suite is given. */
export function laneFromArgv(argv: readonly string[]): Lane | undefined {
  const index = argv.indexOf("--suite");
  const name = index === -1 ? undefined : argv[index + 1];
  return name === undefined ? undefined : SUITES[name];
}

export function parseLane(value: string | undefined): Lane | undefined {
  return value === "elementx" || value === "opentodo" || value === "artefact" || value === "bitwarden"
    ? value
    : undefined;
}
