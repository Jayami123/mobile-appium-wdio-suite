# P3-AF-FIND-004: an oversized Office part is converted, not refused

- **Label:** FINDING (a behaviour mismatch against the engine's own cap; hardening). Not an exploit: no data was read, memory stayed bounded, and no hang was seen. Not reported upstream.
- **Case:** `P3-AF-XXE-001`, the `part-49-mib` row. The oracle says: refused with an error, never convert. The row is asserted plainly and is red; the marker is in the spec.
- **Version:** Artefact v3.0.0-beta.11, the pinned APK. Android emulator API 34 x86_64.
- **Evidence:** discovery run 47752750181 (the three 49 MiB variants: document, styles, numbering, each opened and exported), and spec run 47756981846 (the `part-49-mib` row red). Two observations.

## What the engine says

- `engine/crates/create/src/office/xml.rs:7` `MAX_XML_BYTES = 48 << 20`. `text_of` (`xml.rs:12-16`) returns `None` for a larger part.
- `engine/crates/create/src/office/mod.rs:143` `Package::xml` turns that `None` into an error (`zip_message(TooLarge)`), for any XML part the converter reads.
- Reading: a 49 MiB `word/document.xml` (the part the converter parses) must be refused. Styles and numbering parts of 49 MiB must be refused in the same way.

## What was observed

| Variant                 | Where the 49 MiB part is | Result                                    | Export                                    |
| ----------------------- | ------------------------ | ----------------------------------------- | ----------------------------------------- |
| `part-49-mib`           | `word/document.xml`      | opened as a viewer after about 3.4 to 5 s | exported, about 7.4 KB PDF, process alive |
| `part-49-mib-styles`    | `word/styles.xml`        | opened, same timing                       | exported, about 7.4 KB PDF                |
| `part-49-mib-numbering` | `word/numbering.xml`     | opened, same timing                       | exported, about 7.4 KB PDF                |

- The `document` variant: the docx is 50,893 bytes (compressed), the viewer marker "Page 1 of 1" showed after 3,372 ms, and the export is 7,410 bytes. The sentinel was not in the output.
- The exported PDFs of the discovery run did not contain the marker text "BIG" that the oversized part starts with (the padding is whitespace after it). The output is consistent with a near-empty document; the text of the exported PDF was not compared with the control's text in full.
- The control (a plain .docx) exports about 8.1 KB.
- No limit line ("too large" or similar) is in the saved notes of the run. The logcat of the export step was not saved for this variant, so the absence of a log line is not established.

## Impact (honest)

- The cap is not enforced on this path, or the part is ignored: the file is converted without an error. That breaks the engine's own statement that such a part is refused.
- Bounded: the process stayed alive at about 85 MB, the conversion took about 4 to 5 s, and no data outside the document was read. The sentinel planted in the cache was not in any output.
- Hardening, not an exploit. A user is shown a blank or near-blank converted page for a file the engine should have refused.

## Open

- Which code path the Word route uses for `word/document.xml`. Not traced to the end in this round: the reading says `Package::xml` is the only reader, and the observation contradicts it. The next step is a trace of the Word-to-PDF route (the `create` crate's docx reader) and a check whether the padded part is read as bytes elsewhere.
- Whether the output really is the empty document: the page text of the exported PDF is not compared to the control's text beyond the sentinel and marker searches.

## Not claimed

- Not verified on a phone, and not verified on a second image.
