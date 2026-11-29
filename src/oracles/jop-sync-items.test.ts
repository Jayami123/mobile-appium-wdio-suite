import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { distinctIdsWithMarker, itemsWithMarker, JopItemError, parseJopItem, propfindNames } from "./jop-sync-items.js";

const ID = "0eb9650faca94705b2fc92206a92af15";
const FILE = `${ID}.md`;

function note(over: Partial<Record<string, string>> = {}): string {
  const meta: Record<string, string> = {
    id: ID,
    created_time: "2026-11-28T22:11:33.370Z",
    updated_time: "2026-11-28T22:11:33.370Z",
    parent_id: "00000000000000000000000000000001",
    type_: "1",
    ...over,
  };
  const lines = Object.entries(meta).map(([k, v]) => `${k}: ${v}`);
  return `l4-probe-a-1234 title\n\nbody line one\nbody line two\n\n${lines.join("\n")}\n`;
}

void describe("parseJopItem", () => {
  void it("parses a note: title, body and metadata", () => {
    const item = parseJopItem(FILE, note());
    assert.equal(item.kind, "note");
    assert.equal(item.title, "l4-probe-a-1234 title");
    assert.equal(item.body, "body line one\nbody line two");
    assert.equal(item.parentId, "00000000000000000000000000000001");
    assert.equal(item.updatedTime, "2026-11-28T22:11:33.370Z");
  });

  void it("parses a notebook (type_ 2, observed on this image)", () => {
    const text = `Welcome!\n\n\n\nid: ${ID}\nupdated_time: 2026-11-28T22:11:33.370Z\nparent_id: \ntype_: 2\n`;
    const item = parseJopItem(FILE, text);
    assert.equal(item.kind, "notebook");
    assert.equal(item.body, "");
    assert.equal(item.parentId, "");
  });

  void it("parses resource metadata (type_ 4, observed on this image)", () => {
    const item = parseJopItem(FILE, note({ type_: "4" }));
    assert.equal(item.kind, "resource");
  });

  void it("keeps body lines that look like key lines when they sit above the metadata block", () => {
    const text = `T\n\nkey: value looks like metadata\n\nid: ${ID}\nupdated_time: 1\ntype_: 1\n`;
    const item = parseJopItem(FILE, text);
    assert.equal(item.body, "key: value looks like metadata");
  });

  void it("rejects a truncated item with no metadata block", () => {
    const text = `T\n\nonly a body with no metadata at all\n`;
    assert.throws(
      () => parseJopItem(FILE, text),
      (e: unknown) => e instanceof JopItemError && e.reason === "truncated",
    );
  });

  void it("rejects an item cut off inside the metadata (no updated_time)", () => {
    const text = `T\n\nbody\n\nid: ${ID}\ntype_: 1\n`;
    assert.throws(
      () => parseJopItem(FILE, text),
      (e: unknown) => e instanceof JopItemError && e.reason === "truncated",
    );
  });

  void it("rejects an id that does not match the file name", () => {
    assert.throws(
      () => parseJopItem(FILE, note({ id: "ffffffffffffffffffffffffffffffff" })),
      (e: unknown) => e instanceof JopItemError && e.reason === "malformed",
    );
  });

  void it("rejects a file name that is not <32 hex>.md", () => {
    assert.throws(
      () => parseJopItem("info.json", note()),
      (e: unknown) => e instanceof JopItemError && e.reason === "malformed",
    );
  });

  void it("rejects an unknown type_ code instead of guessing", () => {
    assert.throws(
      () => parseJopItem(FILE, note({ type_: "9" })),
      (e: unknown) => e instanceof JopItemError && e.reason === "unknown-type",
    );
  });

  void it("rejects an empty title line", () => {
    assert.throws(
      () => parseJopItem(FILE, `\n\nbody\n\n${note().split("\n").slice(5).join("\n")}`),
      (e: unknown) => e instanceof JopItemError,
    );
  });
});

void describe("propfindNames", () => {
  void it("returns decoded file names from a depth-1 listing and skips nothing else", () => {
    const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">
      <d:response><d:href>/remote.php/dav/files/qa-owner/Joplin/</d:href></d:response>
      <d:response><d:href>/remote.php/dav/files/qa-owner/Joplin/${ID}.md</d:href></d:response>
      <d:response><d:href>/remote.php/dav/files/qa-owner/Joplin/info.json</d:href></d:response>
      <d:response><d:href>/remote.php/dav/files/qa-owner/Joplin/note%20with%20space.md</d:href></d:response>
    </d:multistatus>`;
    assert.deepEqual(propfindNames(xml), [`${ID}.md`, "info.json", "note with space.md"]);
  });
});

void describe("marker filtering and duplicates", () => {
  const a = parseJopItem(FILE, note());
  const b = parseJopItem(
    "11111111111111111111111111111111.md",
    note({ id: "11111111111111111111111111111111" }).replace(/^id: .*$/m, "id: 11111111111111111111111111111111"),
  );

  void it("finds items by marker in title or body", () => {
    assert.equal(itemsWithMarker([a, b], "l4-probe-a-1234").length, 2);
    assert.equal(itemsWithMarker([a, b], "no-such-marker").length, 0);
  });

  void it("counts distinct ids, so one note written twice still counts once and two notes count twice", () => {
    assert.equal(distinctIdsWithMarker([a, a], "l4-probe-a-1234"), 1);
    assert.equal(distinctIdsWithMarker([a, b], "l4-probe-a-1234"), 2);
  });
});
