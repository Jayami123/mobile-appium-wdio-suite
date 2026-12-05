// Not run in CI: Element X is blocked by PRODUCT BUG P3-EX-BUG-001 (docs/findings/P3-EX-BUG-001-element-x-main-thread-hang-after-login.md).
/**
 * Pure readers for the Element X diagnostics: how long each element search took (from the Appium server log) and which
 * login lines the harness containers logged. Capture only; nothing here changes how the smoke runs.
 */

export interface Search {
  /** Time of day the request reached Appium. */
  readonly at: string;
  readonly selector: string;
  /** Undefined when no response was logged. */
  readonly ms: number | undefined;
  readonly status: number | undefined;
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;-]*m`, "g");
const PATH = "(\\/session\\/[^/ ]+\\/(?:element\\/[^/ ]+\\/)?elements?)";
const REQUEST = new RegExp(`^\\S+ (\\S+) .*\\[HTTP\\] --> POST ${PATH} (.*)$`);
const RESPONSE = new RegExp(`\\[HTTP\\] <-- POST ${PATH} (\\d{3}) (\\d+) ms`);

function selectorOf(body: string): string {
  const value = /"value":"((?:[^"\\]|\\.)*)/.exec(body)?.[1] ?? body;
  return value.replace(/\\(.)/g, "$1");
}

export function parseSearches(log: string): Search[] {
  const searches: { at: string; selector: string; ms: number | undefined; status: number | undefined }[] = [];
  const open = new Map<string, number[]>();
  for (const raw of log.split(/\r?\n/)) {
    const line = raw.replace(ANSI, "");
    const request = REQUEST.exec(line);
    if (request) {
      const path = request[2] ?? "";
      const waiting = open.get(path) ?? [];
      waiting.push(searches.length);
      open.set(path, waiting);
      searches.push({ at: request[1] ?? "", selector: selectorOf(request[3] ?? ""), ms: undefined, status: undefined });
      continue;
    }
    const response = RESPONSE.exec(line);
    if (!response) continue;
    const index = open.get(response[1] ?? "")?.shift();
    const search = index === undefined ? undefined : searches[index];
    if (search === undefined) continue;
    search.status = Number(response[2]);
    search.ms = Number(response[3]);
  }
  return searches;
}

export function searchSummary(searches: readonly Search[]): string {
  const times = searches.flatMap((s) => (s.ms === undefined ? [] : [s.ms])).sort((a, b) => a - b);
  const unanswered = searches.length - times.length;
  if (times.length === 0) return `element searches: ${String(searches.length)}, none answered`;
  const median = times[Math.floor((times.length - 1) / 2)] ?? 0;
  return [
    `element searches: ${String(searches.length)}`,
    `min ${String(times[0] ?? 0)} ms`,
    `median ${String(median)} ms`,
    `max ${String(times.at(-1) ?? 0)} ms`,
    `over 5000 ms: ${String(times.filter((t) => t > 5000).length)}`,
    `unanswered: ${String(unanswered)}`,
  ].join(", ");
}

export function searchLine(search: Search): string {
  const took = search.ms === undefined ? "no answer" : `${String(search.ms)} ms (${String(search.status)})`;
  return `${search.at} ${took.padEnd(18)} ${search.selector.slice(0, 110)}`;
}

const LOGIN = /POST \/_matrix\/client\/(?:v3|r0)\/login\b|Got login request/;

/**
 * Lines of one container log that show a login POST. An access-log line is written when a request is answered, so a
 * request that is still hanging may not show here.
 */
export function loginLines(log: string): string[] {
  return log.split(/\r?\n/).filter((line) => LOGIN.test(line));
}
