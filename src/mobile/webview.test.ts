import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { devtoolsSockets, httpHosts } from "./webview.js";

void describe("devtoolsSockets", () => {
  const table = [
    "0000000000000000: 00000002 00000000 00010000 0001 01 4021 @webview_devtools_remote_2548",
    "0000000000000000: 00000002 00000000 00010000 0001 01 4022 @webview_devtools_remote_25489",
    "0000000000000000: 00000003 00000000 00000000 0001 03 4023 @webview_devtools_remote_2548",
  ].join("\n");

  void it("picks the sockets of that process only, once each", () => {
    assert.deepEqual(devtoolsSockets(table, "2548"), ["webview_devtools_remote_2548"]);
    assert.deepEqual(devtoolsSockets(table, "1"), []);
  });
});

void describe("httpHosts", () => {
  void it("lists distinct http and https hosts and ignores everything else", () => {
    const pages = [
      { url: "http://10.0.2.2:8082/" },
      { url: "http://10.0.2.2:8082/settings" },
      { url: "about:blank" },
      { url: 5 },
      null,
    ];
    assert.deepEqual(httpHosts(pages), ["10.0.2.2:8082"]);
    assert.deepEqual(httpHosts({}), []);
  });

  void it("shows a second host when another site is open", () => {
    const pages = [{ url: "http://10.0.2.2:8082/" }, { url: "https://open-todo.app/docs/" }];
    assert.deepEqual(httpHosts(pages), ["10.0.2.2:8082", "open-todo.app"]);
  });
});
