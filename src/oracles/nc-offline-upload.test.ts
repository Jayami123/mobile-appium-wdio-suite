import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chunkResultsFromLogcat,
  chunkSizeFor,
  chunksCompleteInOrder,
  DEFAULT_CHUNK_SIZE,
  expectedChunkSizes,
  isChunkedUpload,
  MIN_CHUNK_SIZE,
  transferIdFromLogcat,
  uploadFinishedOk,
} from "./nc-offline-upload.js";

// Fixtures: exact lines from probe round 12 (run 46230187883, artifact p3-lane1-probe-round12-46230187883).
const FILE = "lane1-drop-5945f1cb.bin";
const SERVER_MAX = 104_857_600;
const MKCOL =
  "11-29 05:44:50.622 D/OwnCloudClient #2( 2528): REQUEST MKCOL /remote.php/dav/uploads/qa-owner/3ef3b8acf20253262091be77aba60cbc";
const CHUNK1 = `11-29 05:45:13.052 D/ChunkedFileUploadRemoteOperation( 2528): Upload of /storage/emulated/0/Download/${FILE} to /${FILE}, chunk id: 1 from 0 size: 104857600, HTTP result status 201`;
const CHUNK2_SOCKET_FAILURE = `11-29 05:45:14.166 E/UploadFileOperation( 2528): Upload of /storage/emulated/0/Download/${FILE} to /${FILE}: Socket exception`;
const CHUNK2_RESUMED = `11-29 05:45:44.512 D/ChunkedFileUploadRemoteOperation( 2528): Upload of /storage/emulated/0/Download/${FILE} to /${FILE}, chunk id: 2 from 104857600 size: 104857600, HTTP result status 201`;
const CHUNK3 = `11-29 05:45:45.769 D/ChunkedFileUploadRemoteOperation( 2528): Upload of /storage/emulated/0/Download/${FILE} to /${FILE}, chunk id: 3 from 209715200 size: 40284800, HTTP result status 201`;
const FINISHED = `11-29 05:45:46.326 I/UploadFileOperation( 2528): Upload of /storage/emulated/0/Download/${FILE} to /${FILE}: Operation finished with HTTP status code 201 (success)`;
const NORMAL_100MB = "11-29 05:44:50.461 D/UploadFileOperation( 2528): ⬆️normal upload";
const CHUNKED_250MB = "11-29 05:44:50.619 D/UploadFileOperation( 2528): chunked upload operation will be used";

void describe("nc-offline-upload: the chunk-size rule (library 2.27.0)", () => {
  void it("uses the server maximum when the server reports one", () => {
    assert.equal(chunkSizeFor(true, SERVER_MAX), SERVER_MAX);
    assert.equal(chunkSizeFor(false, SERVER_MAX), SERVER_MAX);
  });

  void it("falls back to the default on Wi-Fi and the minimum on mobile when the maximum is unknown", () => {
    assert.equal(chunkSizeFor(true, -1), DEFAULT_CHUNK_SIZE);
    assert.equal(chunkSizeFor(false, 0), MIN_CHUNK_SIZE);
  });

  void it("never goes below the minimum chunk size", () => {
    assert.equal(chunkSizeFor(true, 1000), MIN_CHUNK_SIZE);
  });

  void it("chunks a 250,000,000-byte file and not a 100,000,000-byte file (round 10 and round 9 logcat)", () => {
    assert.equal(isChunkedUpload(250_000_000, true, SERVER_MAX), true);
    assert.equal(isChunkedUpload(100_000_000, true, SERVER_MAX), false);
    assert.ok(CHUNKED_250MB.includes("chunked upload operation will be used"));
    assert.ok(NORMAL_100MB.includes("normal upload"));
  });
});

void describe("nc-offline-upload: the expected chunks", () => {
  void it("splits 250,000,000 bytes at 104,857,600 into three chunks with the remainder last", () => {
    assert.deepEqual(expectedChunkSizes(250_000_000, SERVER_MAX), [104_857_600, 104_857_600, 40_284_800]);
  });

  void it("refuses non-positive sizes", () => {
    assert.throws(() => expectedChunkSizes(0, SERVER_MAX), /must be positive/);
    assert.throws(() => expectedChunkSizes(10, 0), /must be positive/);
  });
});

void describe("nc-offline-upload: parsing the logcat", () => {
  void it("finds the transfer id from the most recent MKCOL line", () => {
    assert.equal(transferIdFromLogcat(MKCOL, "qa-owner"), "3ef3b8acf20253262091be77aba60cbc");
  });

  void it("returns undefined when no chunked upload has started", () => {
    assert.equal(transferIdFromLogcat("nothing here", "qa-owner"), undefined);
  });

  void it("refuses a user name with unexpected characters", () => {
    assert.throws(() => transferIdFromLogcat(MKCOL, "qa owner"), /plain account name/);
  });

  void it("reads each chunk result with its id, offset, size and HTTP status", () => {
    const results = chunkResultsFromLogcat([CHUNK1, CHUNK2_SOCKET_FAILURE, CHUNK2_RESUMED, CHUNK3].join("\n"));
    assert.deepEqual(
      results.map((r) => [r.chunkId, r.size, r.httpStatus]),
      [
        [1, 104_857_600, 201],
        [2, 104_857_600, 201],
        [3, 40_284_800, 201],
      ],
    );
  });

  void it("does not invent a chunk result from the socket failure line", () => {
    assert.equal(chunkResultsFromLogcat(CHUNK2_SOCKET_FAILURE).length, 0);
  });

  void it("recognises the final success line for this file name only", () => {
    assert.equal(uploadFinishedOk(FINISHED, FILE), true);
    assert.equal(uploadFinishedOk(FINISHED, "lane1-drop-00000000.bin"), false);
  });
});

void describe("nc-offline-upload: the chunk judgement", () => {
  const sizes = [104_857_600, 104_857_600, 40_284_800];

  void it("is complete when every expected chunk reported 201 in order, with the resumed chunk counted once", () => {
    const results = chunkResultsFromLogcat([CHUNK1, CHUNK2_SOCKET_FAILURE, CHUNK2_RESUMED, CHUNK3].join("\n"));
    assert.equal(chunksCompleteInOrder(results, sizes), true);
  });

  void it("is not complete when chunk 2 never reported 201", () => {
    const results = chunkResultsFromLogcat([CHUNK1, CHUNK2_SOCKET_FAILURE].join("\n"));
    assert.equal(chunksCompleteInOrder(results, sizes), false);
  });

  void it("is not complete when a chunk has the wrong size", () => {
    const results = chunkResultsFromLogcat([CHUNK1, CHUNK3].join("\n"));
    assert.equal(chunksCompleteInOrder(results, sizes), false);
  });
});
