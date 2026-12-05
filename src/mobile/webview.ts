import { adb, shell } from "../oracles/adb.js";
import { waitReady } from "./ready.js";

/**
 * Which hosts an app's WebView has loaded, read from its devtools socket over `adb forward`. No WebView context and no
 * chromedriver. The probe read OpenTodo's pages this way (run 47400560542).
 */

/** Devtools socket names of one process, from `/proc/net/unix`. */
export function devtoolsSockets(procNetUnix: string, pid: string): string[] {
  const names = [...procNetUnix.matchAll(/@(webview_devtools_remote_(\d+))\b/g)]
    .filter((match) => match[2] === pid)
    .map((match) => match[1] ?? "");
  return [...new Set(names)];
}

/** The distinct hosts of the http and https pages in a devtools `/json` listing. */
export function httpHosts(pages: unknown): string[] {
  if (!Array.isArray(pages)) return [];
  const hosts = pages.flatMap((page: unknown) => {
    const url = typeof page === "object" && page !== null ? (page as { url?: unknown }).url : undefined;
    if (typeof url !== "string" || !URL.canParse(url)) return [];
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? [parsed.host] : [];
  });
  return [...new Set(hosts)];
}

async function readHosts(appPackage: string): Promise<string[]> {
  const pid = (await shell(`pidof ${appPackage}`)).trim().split(/\s+/)[0] ?? "";
  const hosts: string[] = [];
  for (const socket of devtoolsSockets(await shell("cat /proc/net/unix"), pid)) {
    const port = (await adb(["forward", "tcp:0", `localabstract:${socket}`])).toString("utf8").trim();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10_000) });
      hosts.push(...httpHosts(await response.json()));
    } finally {
      await adb(["forward", "--remove", `tcp:${port}`]);
    }
  }
  return [...new Set(hosts)];
}

/** Waits until the app's WebView has at least one http(s) page, then returns the distinct hosts. */
export async function webViewHosts(browser: WebdriverIO.Browser, appPackage: string): Promise<string[]> {
  return waitReady(
    browser,
    async () => {
      const hosts = await readHosts(appPackage);
      return hosts.length > 0 ? hosts : undefined;
    },
    { what: `${appPackage} WebView page`, timeoutMs: 30_000, intervalMs: 2000 },
  );
}
