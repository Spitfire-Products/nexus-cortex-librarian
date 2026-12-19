# @nexus-cortex/librarian

Cited answers over a document set — for AI agents and for people. Point it at the nexus-cortex docs, a company SOP folder, any directory of Markdown / text / HTML and, from 0.2.0, Word, Excel, PDF and CSV files.
Local by default (no telemetry, nothing uploaded); an answer needs no model unless you configure one.

**Nothing to configure for the nexus-cortex docs.** The package ships a built-in corpus, `cortex-docs`: a snapshot of the nexus-cortex user documentation (the user guide, configuration, hooks, secrets, saved sign-ins, scheduling, architecture, canon and autoresearch guides, the package READMEs, a generated settings reference `levers.md` with one section per environment variable, and a generated `commands.md` with every slash command and `cortex` subcommand). With no `corpora.json` at all:

```
nexus-librarian list                          # cortex-docs (built-in)
nexus-librarian ask "how do I add a hook?"    # a cited answer from the docs; the harness's /ask and `cortex ask` use the same call
```
It is public text only (the build refuses any file naming a developer machine, a private host, a token-looking string or an e-mail address) and it is re-indexed whenever the package version changes. Your own corpora sit next to it, and once you have configured one, a question without `--corpus` searches YOUR corpora only (a company SOP library is never answered from the harness manual); ask the built-in docs explicitly with `--corpus cortex-docs`. To replace it, define a corpus with the id `cortex-docs` (yours wins); to remove it, put `"builtin": false` at the top level of any config file. `corpus_list` (MCP) and `nexus-librarian list` mark it `(built-in)`.

```
~/.cortex/corpora.json      (or <project>/.cortex/corpora.json, or $LIBRARIAN_CONFIG)
{ "builtin": false,         // optional: leave the built-in nexus-cortex docs out
  "corpora": [ { "id": "sops", "title": "Company SOPs", "paths": ["/srv/sops"], "extensions": [".md", ".txt", ".html"] } ],
  "answer":  { "provider": "openai-compatible", "baseUrl": "http://localhost:11434/v1", "model": "llama3.1:8b" } }   // optional; default = extractive

nexus-librarian status | list | documents [id] | index | search "<q>" [--all] | ask "<q>" [--all] | eval cases.tsv -k 4 | doctor [--all]    (nexus-librarian --help lists every command with an example; --version prints the version)
claude mcp add nexus-librarian -- nexus-librarian-mcp        # tools: corpus_list, corpus_search, corpus_answer
```
## 0.2.0: Word, Excel, PDF and CSV files

Supported formats: **.docx** (also .docm, .dotx, .dotm; macros are never read or run), **.xlsx** (also .xlsm, .xltx, .xltm), **.pdf with a text layer**, **.csv / .tsv**. Plus the text formats of 0.1 (Markdown, text, HTML, reStructuredText, AsciiDoc), which behave exactly as before. Old binary Office files (.doc, .xls, .ppt) and .pptx are not read; they are reported by name (save them as .docx / .xlsx / .pdf).

**No OCR unless you switch on page reading (0.7.0, "Reading scanned pages (optional)" below).** A scanned PDF page has no text layer and is NOT indexed. `status` and `doctor` count those pages ("unindexed pages: 412 (no text layer; a scanned page is read only when a "vision" block is on: ...)") and say `coverage is NOT complete` whenever a page or file was left out, so a missing answer is never mistaken for "the library says nothing". Password-protected files are reported as protected and never opened; corrupt files are reported with their reason; neither stops the run.

**PDF reading needs Node.js 22 or newer.** On Node.js 20 Word, Excel, CSV and text files are read as usual and every PDF is reported as `unsupported` (never as corrupt); after a Node upgrade the next `index` run reads them.

**The `index` step.** Documents are read once, by `nexus-librarian index [id]` (and by `add` and `refresh`), with progress per file, a per-file time limit and a cache keyed by the file's content, so an interrupted run resumes where it stopped and a renamed or re-saved identical file is not read again. **A search never extracts.** If files are new or changed and not yet extracted, the search answers from what exists and its note says so: `4 of 9 document files in sops are not extracted yet ... run nexus-librarian index sops` (JSON: `notExtracted`). The first `index` of a large folder can take minutes; extraction runs in the calling process. `index --force` re-reads everything (the content cache still answers when the bytes are unchanged).

**Citations.** A passage from an extracted file carries the place in the original, not a line range of extracted text:

```
Quality Manual.pdf, p.7                     (p.7-8 when the passage runs across a page break)
Work Instruction 14.docx › 4 Calibration › 4.2 Gauges (p.5 approx.)     (the page is shown only when the file records one)
Parts List.xlsx › Parts!A12:F18             (sheet and cell range; CSV: the file name is the sheet)
```
`search --json` hits and the `corpus_search` tool add `loc` (`page`, `pageEnd`, `headingPath`, `sheet`, `range`, `src`), `cite` and `open` (`path`, `page` or `sheet` + `range`, `hint`); `ask` sources carry `loc` and `cite`. Text passages are unchanged: `file › heading:start-end`, no new keys. For extracted files `lines` index the extracted text under `~/.cortex/librarian/<id>/mirror/`.

**New libraries** made by `add` list `.docx .xlsx .pdf .csv .tsv` by default in addition to the 0.1 types; a library that is already registered keeps its own list (add the extensions to its `corpora.json` entry, then run `index`). Files over `extract.maxFileMB` (100) are skipped without being opened; extracted text per file is cut at `maxTextKB` (2000) with a marker; the 200 MB candidate cap applies to extracted text.

```
{ "id": "sops", "paths": ["/srv/sops"], "extensions": [".md", ".docx", ".xlsx", ".pdf", ".csv"],
  "extract": { "docx": true, "xlsx": true, "pdf": true, "csv": true, "maxFileMB": 100, "maxPages": 400, "maxTextKB": 2000, "timeoutSec": 120 },
  "sensitive": false }       // a "vision" block reads scanned pages (0.7.0, below); an "ocr" block is accepted and ignored
```
`"sensitive": true` keeps passages off any answer model that is not on this machine or a private network (the answer stays extractive and says so). Upgrading from 0.1.x: the stored index is rebuilt once on the next search or `index` (text files are re-read, nothing is lost).

## 0.7.3 (Word pictures: crop, placed size, drawn shapes; text boxes read once; picture fills in VML)

Everything below is opt-in or additive. A caller that asks for none of the new options gets what 0.7.2 returned, byte for byte (the tests pin the output of 46 fixtures, with and without `images`, against digests taken before the change).

- **`imageDetail` (with `images`)**: each Word picture also carries the data a page needs to show it as the author did. `crop: { l, t, r, b }` is the fraction of the STORED picture the author cut away from each side in Word (`a:srcRect`), 0 to 1, rounded to 4 places, absent when the picture is not cropped. `placed: { wMm, hMm }` is the size the picture is placed at (`wp:extent`), in millimetres, rounded to 0.1 (for a picture of a drawing group: its box in the group times the group's size). `wrap` is `inline` (in the text line) or `float` (anchored). `drawnShapes` is the number of drawn shapes in the same paragraph (see below). The bytes are never cut or resized. Crop, size and wrap are read for plain pictures, pictures in text boxes, picture-filled shapes and the members of a drawing group; a VML picture carries none of them.
- **A negative crop** (Word's padding: the picture is shown smaller than its frame) cannot be applied as a crop. It is read as 0 on that side, and a warning says how many pictures had one. A crop whose sides leave nothing of the picture (left plus right, or top plus bottom, 100 percent or more) is ignored, with a warning.
- **Drawn shapes are counted, never carried.** With `imageDetail`, a drawn shape (an arrow, a line, an outline box: a DrawingML `wps:wsp` or connector, or a VML `v:line`, `v:rect`, `v:oval`, `v:roundrect`, `v:polyline`, `v:curve`, `v:arc`, `v:shape`) that is neither a text box (its words are in the text) nor a picture fill (it is a picture) is counted. Shapes in the paragraph of a picture, or inside a drawing group with it, are on that picture as `drawnShapes` and named in one warning per paragraph (`picture 3 (Gauge): 2 drawn shape(s) (arrows, lines, outline boxes) in its paragraph are not carried`). Shapes in paragraphs with no picture are counted once for the document. A shape that lies over a picture is not told from one beside it: the position is not read, only the paragraph.
- **`dedupeTextBoxes`**: Word writes a text box twice (a DrawingML box and a VML copy), and the words of a box are in the text twice (a `Text box:` note and a paragraph). By default that stays as it is, so a document already read keeps its lines and passages. With `dedupeTextBoxes: true` each box is read once: the note stays, the copy goes, a warning says how many boxes, and the passages after a box start earlier. Only a box whose copy has exactly the same words is changed. With `imageDetail` and without this option a warning says how many boxes are read twice. A result read with the option is never read from or written to the text cache.
- **Pictures inside text boxes** were already returned once, anchored to the paragraph that holds the box, with `inTextBox: true`. Tests now state what is covered: a DrawingML text box with its VML copy; two paragraphs, a table, a content control (`w:sdt`) or tracked insertions around or inside a box; a box in a table cell; a VML group (`v:group`) of boxes; a drawing group (`wpg:wgp`) or a canvas (`wpc:wpc`) of boxes, with or without a picture of its own, with the VML group as the copy. **New:** a VML shape filled with a picture (`v:fill type="frame"` or `tile`, with or without a label) is returned as a picture with `shapeFill: true`. **Not covered:** a text box inside a text box (its picture can come back more than once), pictures in text boxes of headers and footers (not read), a picture fill that is not an embedded picture.
- **Types**: `ExtractedImage` gains the optional fields above (the type `ImageView` holds them); `ExtractConfig` gains `imageDetail` and `dedupeTextBoxes`.

## 0.7.2 (page reading: the no-answer summary says what happened, README field notes)

- **Wording only: "tried" is no longer used in two senses.** When the reader did not answer at all, 0.7.1 printed `(1 tried at 127.0.0.1, none was accepted, 7 s)` and, on the next line, `the reader did not answer; no page was counted as tried`: a request was "tried" in one line and no page was "tried" in the next. Now the head line is `(1 request to 127.0.0.1 got no answer, 7 s)` (`N requests to ... got no answer` for more than one), and the stop line is `the reader did not answer; no page was counted as an attempt`. A request that got an answer still reads `(N sent to HOST, S s)`. Behaviour, exit codes, stored pages and keys are unchanged: only these two texts (and the API's `pageRead.stopped`, which carries the stop line) differ.
- **README:** a field-notes paragraph in "Reading scanned pages (optional)": the reader's prompt cache and its memory, how to cure a page that failed only because `timeoutSec` was too low (raise it, then `index --force`), that a busy `llama-server` still answers the status check, and the exit codes of `index` for page reading (reader did not answer: 0; refused or invalid `vision` block: 3).
- Verified here: the two texts in `tests/pageread/failures.test.ts`, and the exit code 0 of `index` with a reader that does not answer in `tests/pageread/cli.test.ts`. **Not verified: the field notes** (cache figures, `--cache-ram`, the status check of a busy server); they are from field reports of a real llama.cpp reader, not from this package's tests.

## 0.7.1 (page reading: picture first, a failed connection is not a try, a pixel cap)

- **The picture goes first.** The message to the reader is now the page picture, then the prompt (it was the prompt, then the picture). In a field report on six handwritten pages, with the same server, the same pictures and temperature 0, a small OCR model made fewer character errors that way (.070 against .078). A model that wants the text first is served with `"imageFirst": false`. The order changes the answer, so **`imageFirst` is part of the key of a stored page**: after the upgrade the pages read under 0.7.0 are read again once (the 0.7.1 default is another key).
- **Defect fixed: a reader that did not answer used up the attempts of the pages.** In 0.7.0 a refused connection, an unknown host, or a timeout before any reply byte counted as an attempt against the page, so three runs with the reader not started gave the pages up (until `index --force`). Now a CONNECTION-LEVEL failure counts for nothing: the run stops after the first one with `the reader did not answer; no page was counted as tried`, and the pages stay waiting (counted in "wait for the next run"). Only a REPLY-LEVEL failure counts as a try: an HTTP error status, an answer that cannot be used (cut at the output limit, not JSON, no text), a redirect, or a timeout AFTER the reply had started, or no reply byte in time while the reader still answers a status check. A refused key (401 / 403) still stops the run, and counts. When nothing was accepted the summary line says `tried`, not `sent`: `scans: page reading: ... (1 tried at 127.0.0.1, none was accepted, 0.1 s)`. `refresh()` returns `pageRead.accepted` (optional; the requests the reader answered).
- **A slow page is not a dead reader.** The request is not streamed, so a reader sends no byte until the whole page is done: on a CPU a page that needs longer than `timeoutSec` looked like a dead reader, stopped the run at that page and, as the order is the same every run, blocked every page behind it. Now a no-byte timeout makes ONE status check (`GET <endpoint>/models`, 5 s). If any HTTP reply arrives the reader is there: the page counts as a try (reason `no answer within N s while the reader is running: the page needs longer than "timeoutSec" (raise it)`, three tries and it is given up) and the run goes on to the next page. If nothing answers, it is connection-level as above: not counted, the run stops. A refused connection or an unknown host makes no status check.
- **A pixel cap: `vision.maxPixels`** (default 4000, the longest side of the picture). `dpi` stays the upper bound; a page that would be larger at that dpi (a 1875 x 2790 pt sheet is 4255 x 6015 px at 150 dpi, a 10 MB PNG) is drawn again with `pdftoppm -scale-to`, so only that page is drawn smaller and no page is skipped for size. `maxPixels` is part of the key of a stored page.
- **README:** `--count-pages` needs one `index` first on a new library (and says what it prints before); the llama-server line has `-np 1` and `--jinja`; a specialist model's native prompt goes in `prompt`; and a field report's CPU time per page.
- Verified here as for 0.7.0: fake rasteriser and fake endpoint, plus the real `pdftoppm` for the pixel cap. **Not verified: no real vision model was called for these changes**; the .070 / .078 figures are from the field report, not from this package's tests.

## 0.7.0 (reading scanned pages, optional)

- **New and opt-in: a PDF page with no text layer (a scan) can be read by a vision model.** With a `vision` block for a library, `nexus-librarian index` and `refresh` draw each such page to a picture (with `pdftoppm`, from poppler-utils), send it to ONE OpenAI-compatible chat endpoint that takes an image (the intended use is a small OCR vision model on a local server) and index the text that comes back. The passage is cited `Manual.pdf, p.7 (OCR)`. Section "Reading scanned pages (optional)" below has the settings, the limits and the privacy rules. **With no `vision` block, or with `"enabled": false`, nothing changes**: no page is drawn, no request is made, the extracted text of every file is byte for byte what 0.6.7 stored.
- **Private by default.** `"private": true` is the default and means the endpoint host must be this machine or a private network (127/8, `::1`, `localhost`, 10/8, 172.16/12, 192.168/16, fc00::/7, `*.local`, `*.internal`); anything else is REFUSED with a sentence that names the host, and nothing is sent. A library marked `sensitive` (its own flag, or `vision.sensitive`) refuses every host that is not private, whatever `private` says. A public host needs https, `"private": false` and a library that is not sensitive. Any mistake in the block (an unknown key, a wrong type) makes it invalid and nothing is sent: a typo can never lift a rule.
- **Said honestly.** A page read by a model carries the marker `<!-- p:7 ocr -->` in the extracted text, `loc.ocr: true` and `loc.readBy` (the model) in the hit, and `(OCR)` in the citation. About 5 percent of the words a small reader returns can be wrong: check the pages cited `(OCR)`. A word the reader could not make out is `[?]` in the text (the default prompt asks for it) and the pages with such marks are counted.
- **What `status` and `doctor` say** (per library with a `vision` block): the pages with no text layer, how many are read, failed, gave up or are over the page limit; `page reading: on / ready / NOT REACHABLE / off / REFUSED`, the host and whether it is private, the model; the rasteriser; and how many pages a refresh would send. `doctor` asks the endpoint's model list (a GET that never carries a page); `status` asks nothing.
- **New command option.** `nexus-librarian index <library> --count-pages` (also `refresh <library> --count-pages`) prints how many pages would be sent and exits; it opens the PDFs to find the pages, sends nothing and writes nothing.
- **API (contract version 1, optional fields only):** `refresh()` returns `pageRead` (`RefreshPageRead`) when a block applies; `list()` carries `vision`; `doctor()` carries `corpora[].vision` (`VisionReport`); a hit's `loc` may carry `readBy`. `CONTRACT_VERSION` stays 1.
- **Not in this release:** no confirmation step before the first run (use `--count-pages`, and `maxPagesPerRun`), no blank-page test before a page is sent (a blank page is sent once and answered with nothing, then never again), no picture files (PNG, JPEG) as documents, no second "decision" model (a field test found no reliable gain), no classical OCR engine, no orientation check, no pages with a few characters of text (a scan with only a stamped page number is indexed as before). A page is read only by the one model you name.
- Verified here: the whole step end to end with a FAKE rasteriser and a FAKE endpoint (`tests/pageread/`), and the real `pdftoppm` drawing a page of a synthetic PDF at the size the dpi asks for. **Not verified: no real vision model was called**; the quality of what a real model returns, its speed and its memory use are not measured by this package's tests.

## 0.6.7 (a table is not flagged when the stretch it lies in places it)

- **What a field report showed.** 0.6.6 made the page of a table passage so hard to earn that the number of approximate pages (`pageApprox`) went from 2 of 826 passages (0.6.5) to 48 of 826: 47 new ones were tables (41 in the quality files, 6 in the company processes). Of the 114 quality tables that could be located in Word's own PDF, 82 were unflagged and right, 1 unflagged and wrong, 31 flagged and right and 0 flagged and wrong: the flag on those 31 was noise (the page range it carried always held the true page). 34 of the 41 flagged quality tables were chunks of one long audit checklist that begin with the same title row (one filled cell in a row of 5, 3 to 6 rows per chunk; 26 got a page range, 8 a single page plus the flag), 5 were chunks of a supplier questionnaire (10 to 20 rows, no title row, a single page plus the flag), 2 were tables of a quality manual. 0.6.6 had promised that a chunk with a repeated title row is not flagged; on the real checklist all 34 were.
- **The window lookup.** A table passage that no distinctive cell places (and that the 0.6.6 rules would flag) is now looked up once more, ONLY inside the stretch of the copy between what its neighbours matched: the cells of its first row with content and of its last row, even a cell of 2 words that is common elsewhere in the copy (`Item 7`), are searched there. The table is exact (`page` .. `pageEnd`, no flag) when (a) the first row with content and the last row each have a cell of 2 words or more, with a word of letters in it, that stands on ONE page of the stretch (a cell found on two pages of the stretch is ignored, not guessed; a date, `Yes`, `N/A`, `9 2 2026` are not cells that can do it), (b) the cells of one row that are found agree on the page and the next row that is found is not on an earlier page (for the end: a later one), (c) the row that decided is the first row with content (only a header row of the table, with no cell of 2 words or more merged over the rows below it, may be passed over; a title row that spans the table never decides, so a chunk takes the page of its first content row even when its title row stands on the page before), and the same for the last row, (d) the last page is not before the first, (e) the stretch is about as long as the table itself (half to two and a half times its words, plus 40) and no word of the table that the word alignment placed lies on a page outside the pages found. Anything else keeps the 0.6.6 result: flagged, with `page` .. `pageEnd`. A table placed this way counts as a confident neighbour of the passages after it.
- **A single-page window.** A passage that lies between two confident passages that are on the same page is on that page and exact (0.6.5, unchanged). A flagged chunk that stands between flagged chunks, which the page-level bounds could not narrow, is now narrowed by the window lookup above.
- **Where the flag stays.** The flag is conservative only when the stretch spans several pages and nothing in the table places it on one of them: the cells found are on two pages, the cells of one row disagree, the cells are dates or `Yes` / `No` only, or the table's own text was not found in the stretch (a number that stands only on an earlier page does not decide). The one unflagged wrong table of the 114 could not be reproduced from what is known. A document whose table rows repeat each other almost whole (the same few numbers and phrases over and over) can still get a wrong exact page: on a random stress set of synthetic forms of that kind (1500 forms, not kept in the tests) 0.6.7 had 8 exact-but-wrong table passages of 27151 against 2 for 0.6.6, while flagging 2056 instead of 13737; with only two phrases in the whole form it was 40 against 22 of 7398.
- **Fixtures** (synthetic, `tests/pdfcopy/round067.test.ts`): a 32 to 41 page form of 25 tables, a title row in each, rows of [2 words, 14 to 42 words, 56 to 84 words, empty, empty] drawn from a small pool of common phrases (0.6.6 flags 17 to 23 of 25 tables, 0.6.7 none, wrong 0), with the numbers restarting in each table, running on, a reviewer note between the tables, or a unique title row at the foot of the page before the first content row; a questionnaire of 5 chunks of 10 to 20 rows (0.6.6 flags 5 of 5, 0.6.7 none). The stored page mappings are made again from the stored copies on the next `index` (no converter run).
- Not verified: nothing was run on real LibreOffice output or on real files; the numbers above for 0.6.7 are from synthetic fixtures. Whether the real checklist is exact now depends on what the converter prints for its cells.

## 0.6.6 (the id of a PDF is found on page 1 again; a table page must be earned)

- **Metadata (PDF page 1):** 0.6.5 limited the search for the id with the field's own pattern "anywhere" to the header cells of a Word file, which lost the id of PDFs that carry it on a line of its own (`QPP-083-1-F1` alone on a line below `Issued by:` / `Date:` / `Revision:` / `Pg. 1 of 1`) or as the last token of a line (`Form QPP-083-1`). Page 1 of a PDF is searched again, with a stricter test, only when no label gave the id: the first 8 non-empty lines, first match in reading order, and only a STRUCTURED id: a match that has a letter, a digit and a hyphen (`QPP-083-1-F1`), or is at least 5 characters long with letters and digits (`SOP0831`). Digits only (`0831`, `1`), short tokens (`A1`), sizes (`10x20`) and any number inside a longer line (`Plotter 1:1`, `Section 2.3`, `3/4`, `Laser 1`) are still rejected on a PDF; digits only are still taken only from the header cells of a Word file. The title of a found id is the nearest line of plain text above it (a line with no label, no `Label: value`, no `Pg. 1 of 1`), and only when none stands above it the nearest one below, within those 8 lines. A body or text file first page is not searched this way. The first `index` after the upgrade reads the metadata again.
- **PDF copy pages (tables):** exactness of a table passage is earned. (a) The page of a table passage comes only from cells that can place it: a cell of at least 3 words (with letters) or a long word, or an identifier (a letter and a digit, `PN-5003`) that stands on one page only of the whole copy. A date, `Yes` / `No` / `N/A`, a short name or a form name that stands on more than one page is never used alone. (b) The cells found in the first row (the last row) must be on one page, and the row after it must not be on an earlier page (the row before the last, a later one); if not, or when no cell that places the table is found, the passage is marked approximate with `page` .. `pageEnd`. (c) A cell found on more than one page of the stretch between the neighbouring confident passages is ambiguous (flagged, the earliest page); a cell is looked up inside that stretch first, a text of the cell found only on an earlier page outside it is not counted, and several places for the same first words are told apart by how much more of the cell's text follows. A cell with empty cells under it (merged over rows: the converter prints it beside the middle of its rows) and a title row that spans the table (one cell with text, the others empty, repeated at the start of every chunk of a long table) never place a table: the page is that of the first row with content. A chunk of such a table, with content rows found on one page, stays exact. The stored page mappings are made again from the stored copies on the next `index` (no converter run).
- Not verified: nothing was run on real LibreOffice output or on real quality files; the fixtures are synthetic.

## 0.6.5 (fewer approximate pages in the PDF copy; the id search stays in the header)

- **Metadata:** the search for the id with the field's own pattern anywhere in the first cell, or in the cells of the first table (0.6.3 / 0.6.4), now runs on the header of a Word file only, never on page 1 of a PDF or the beginning of a body. A match of digits and punctuation only (what a broad pattern such as `[0-9]{1,4}` finds in `Plotter 1:1 scale` or `Section 2.3`) is taken when it is the entire cell or a whole standalone token, never when it is joined to other characters (`1:1`, `2.3`, `3/4`, `A1`). The first `index` after the upgrade reads the metadata again.
- **PDF copy pages:**
  - **Bounds.** A passage that could not be aligned with confidence lies between the page the nearest confident passage before it ends on (page 1 for the first) and the page the nearest confident passage after it starts on (the last page for the last). When those are the same page, the passage is on it and the page is exact; a copy of one page makes every passage exact. Otherwise a passage with no words found is that range (`page` .. `pageEnd`) marked approximate, and one with a weak alignment keeps its own estimate held inside the range. This is what a short document's last passage needed: a few body words with the footer and header notes packed after them.
  - **Text boxes:** the `> Text box:` note of a passage is no longer matched (its words are in the body text, and the converter prints a floating box where it likes); a passage that is only such a note still is.
  - **Tables with merged cells:** the start of a table passage is decided by the cells of its first row and the end by those of its last row (a cell merged over several rows is printed beside the middle of its rows); the repeated header text of a header table that is long, or different on the first page, is stripped whole (the limit was 14 words, it is now 60); a copy of two pages has its header and footer stripped too, and the number of pages counts as a page number (`Page 2 of 2`).
  - New in this round: nothing changes in the types; the stored mappings are made again from the stored copies on the next `index` (no converter run).

## 0.6.4 (field fixes: the id in any cell of the header table, `Rev. C` with no colon)

- **Metadata, with `unlabelled: "first-cell"` on `doc_id`:** after the start of the first cell and the middle of the first cell, the doc_id pattern (group 1, first match, reading order) is looked for in all cells of the FIRST table of the header block: the id alone in the last cell of a row, or the second run of a cell (`Form QPP-083-1`). The title is then the first text cell of the block (a logo cell is empty), unless that cell holds labels. Header layouts checked (structure only): a table of `[ID | TITLE]`, `[Issued by | Effective Date | Rev. | Pg.]`, `[Approved]` rows with a continuation header; a table with a logo cell and the id last; one paragraph of runs with the id in two one-letter runs.
- **Implicit revision:** `Rev. C`, `Rev 2`, `REV. b` with no colon, in a cell of its own or in the middle of a line that has no `Label:` in it, is the revision of a header block that has no `Revision:` label (a single letter or a number only; `Rev. Draft` is not one; not read from page 1 of a PDF or the body). A `Revision:` label, a placeholder included, wins.
- The first `index` after the upgrade reads the metadata again from the stored text. Nothing changes for a block with none of these inputs; `CONTRACT_VERSION` stays 1.

## 0.6.3 (field fixes: an id in the middle of the header, a title in its own cell, glued text, a font hint that checks what is installed)

- **Metadata, with `unlabelled: "first-cell"` on `doc_id`:** when the id is not at the START of the first cell (`Issued by: QA QPP-083-1-F1 Revision: A ...`), the field's own pattern (group 1) is looked for anywhere in that cell, on word edges; the labels around it are read as before, and no title is taken from such a cell. When the id is alone in its cell or tab stop (`QPP-075-1` | `Control of Documents` | `Issued by: ...`), the title is the next text cell of the row, up to the first label. Text with no separator between two runs, cells or content controls (`Quality ManualEffective 9/1/2026`) is read with a space where a known label begins after a lower-case letter, a digit or a closing bracket; in a Word header, an absolute-position tab is a tab stop and two content controls side by side are two texts.
- **Font report:** a font whose metric-compatible face IS installed but that fontconfig does not map to it (`Cambria Math` with Caladea installed) is no longer told to install that face: it is listed as needing an alias (`needsAlias` in `--json`), and the README gives the alias.
- The first `index` after the upgrade reads the metadata of every Word file again (the stored header text changed shape); nothing else is touched. A block without these inputs reads exactly as before; `CONTRACT_VERSION` stays 1.

## 0.6.2 (exact pages for header / footer notes and tables in the PDF copy)

- **A Word file's header / footer text is page 1 of the copy, exact.** A passage that is only the `> Header:` / `> Footer:` note of the file gets `loc.page: 1` and `loc.kind: "header"` and no `pageApprox`; header / footer lines packed into a body passage are no longer counted against that passage (they made it approximate).
- **A passage with a table is aligned cell by cell.** `page` is the page of the first non-empty cell, `pageEnd` that of the last; cells in another order, or a cell of several lines interleaved with its neighbours, still resolve; the header row a continued table repeats is not a cell of its own. `pageApprox` only when the first or the last cell cannot be found at all.
- The PDF reader no longer takes lines that repeat at the foot of most pages out of a copy as a footer (a table whose rows look alike lost its edge rows); the page-number mask of the repeated-edge stripper masks only the page's own number.
- The first `index` after the upgrade maps every stored copy again from the stored PDF (no conversion, no converter run). New optional field: `loc.kind` (`HitLocation`); `CONTRACT_VERSION` stays 1.

## 0.6.1 (field fixes: metadata layouts, one indexer at a time, per-document hits, a quieter font report)

- **Metadata** (opt-in per field, nothing changes for a block that does not use them): `unlabelled: "first-cell"` reads an id and a title that have no label at the start of the first cell of the header (`QPP-075-1 Control of Documents Issued by: ...`); `patternMode: "prefer"` keeps a labelled value that does not fit its pattern (flagged in `meta.patternMiss`) instead of dropping it; `meta.blank_template` and `meta.revisionIsDefault` mark an unfilled template, and `filter: { meta: { blank_template: true | false } }` selects them; `Date` is a label of `effective_date` for a form with no `Effective` label; `scripts/csv-to-sidecar.mjs` turns a spreadsheet into `library.meta.json`. See "Document metadata". The first `index` after the upgrade reads every stored reading again from the stored text, without opening a file. `patternMode` stays `require` by default: a pattern that is too narrow still drops a value unless you choose `prefer`.
- **Command line:** `--help` lists `documents` and its flags (it did not); `documents <id>` takes the library as a word (it was ignored, and every library was listed); `documents --help`; `search --per-document n [--dedupe stem|document]`.
- **Locking:** two processes that index the same library no longer race: one lock per library, the second waits and then finds everything done; `LIBRARIAN_LOCK_WAIT_SEC`. See "Two processes, one library".
- **`perDocument`** for `search` / `answer`: up to n best passages per document, twin copies still folded.
- **Font report** (PDF copies): only the fonts a document is SET IN are counted (the East Asian defaults of every font table are no longer reported), the table knows Calibri Light, Cambria Math and Arial Narrow, and the report says plainly which fonts no server can fix (`Tahoma x43: no free metric-compatible face exists ...`), which can be fixed by installing a face (`install Carlito for Calibri`) and which it knows nothing about. JSON: `installable`, `noFreeEquivalent`, `notKnown` beside `unresolved`.
- With none of the new options every CLI, MCP and API output is what it was, apart from the `--help` text, the lines of the font report (an install hint, and the groups), and the new optional keys named above; the new contract goldens only add files (`tests/contract/golden/v1-field/`).

## 0.6.0 (PDF copies of Word files: a page on every Word hit)

- **PDF copies, opt-in.** A `pdfCopy` block renders each Word file to a PDF with LibreOffice headless at `index` / `refresh` time, stores it beside the extracted text and gives EVERY Word passage a page of that PDF: `loc.page` / `loc.pageEnd` / `loc.pageSource: "pdf-copy"` / `loc.pageApprox`, `cite` = `Control of Documents.docx, p.3 (PDF copy)`, `open` = the copy at that page (`kind: "pdf-copy"`, `original` = the Word file). The Word file stays the document of record (`docKey` is unchanged; the copy is never a second document). See "PDF copies of Word files" below.
- **Every hit of the programmatic API has a `cite`** (a text passage: `Notes.md › Section heading`, or `Notes.md, lines 12-20` when it has no heading); `documents()` rows and `refresh()` / `doctor()` gain `pdfCopy`. The CLI and MCP outputs keep their shape.
- Several Word files go through one converter process (chunks of 25; a failed chunk is retried file by file); the converter runs in the process environment (proxy and secret-looking variables stripped; `pdfCopy.fontconfig` sets `FONTCONFIG_FILE`); a **font report** (`doctor`, the `index` summary, `--json`) lists the fonts Word files name that have no metric-compatible face on the server (Calibri without Carlito ...), because that decides whether `(PDF copy)` pages equal Word's.
- New: `scripts/check-soffice.mjs`, a check a server's operator runs to prove LibreOffice renders Word files here (PASS / FAIL, exit code) and whether the fonts are there (`fontCheck: PASS` / `WARN`).
- With no `pdfCopy` block every CLI, MCP and API output is identical to 0.5.0 (no new key, no new line, no new file in the store); the new contract goldens only add files.

## 0.6.0 (PDF copies of Word files: page citations on every Word hit)

- **Opt-in `pdfCopy` block:** each changed Word file is rendered to a PDF by LibreOffice headless (batches of up to 25, one private profile per process, failed files retried on the next index up to 3 times), every Word passage is mapped to a page of THAT copy, and the hit carries `loc.page` / `pageEnd`, `cite` = `Name.docx, p.3 (PDF copy)` and `open` = the copy at that page (the original Word file stays the document of record; the copy is never indexed as a second document). A per-library font report says which fonts the Word files name that have no metric-compatible face on the server (page numbers follow LibreOffice's pagination: with the right fonts they matched Word's own PDF on 211 of 211 pages in a field test). `scripts/check-soffice.mjs` checks a real LibreOffice and its fonts on the server.
- **Every facade hit has a `cite`** (a hit without a location gets `file, lines a-b` or `file › heading trail`). CLI and MCP output are unchanged.
- With no `pdfCopy` block every output is identical to 0.5.0.

## 0.5.0 (document metadata)

- **Per-document metadata, opt-in.** A `metadata` block reads each document's controlled-document header (process / document number, revision, issued / effective / revised dates, approved by, owner, replaces, department, class, status) from the Word header part, page 1 of a PDF or a sidecar file, writes the values in a normal form (dates as YYYY-MM-DD, a revision as an upper-case token), sets unfilled template text (`000`, `MM/DAY/YEAR`, `TBD`) aside as placeholders, and returns `meta` on every hit. See "Document metadata" below.
- New: `documents(id?, { filter, sort })` (the register of a library), `filter: { meta: { revision: 'B', effective_date: { from: '2025-01-01' } } }` on `search` / `answer`, `nexus-librarian documents [--json | --csv]` and `search --meta key=value`.
- With no `metadata` block every CLI, MCP and API output is identical to 0.4.0 (no new key, no new line, no new file in the store).

## 0.4.0 (programmatic API contract v1, caller-scoped allow-list, shipped types)

- **`createLibrarian({ allowedCorpora, config | configFile, isolated, sgrepPath })`**: a stable programmatic API (`list`, `search`, `answer`, `open`, `refresh`, `doctor`) with a frozen JSON contract (`CONTRACT_VERSION = 1`) and shipped TypeScript declarations. See "Programmatic API (contract v1)" below.
- **Allow-list enforced inside the package**: a library outside `allowedCorpora` behaves exactly like one that does not exist (list, search, answer, open, refresh, doctor, status and the MCP tools); `[]` allows nothing.
- An explicit `config` / `configFile` is **isolated** (no global or project registry, no built-in docs unless listed). New: `search({ dedupe: 'document' | 'stem' })`, `docKey` and `alsoIn` on hits, `semantic.sgrepPath` / `sgrepPath` for a self-contained home.
- With none of the new options, every CLI and MCP output is identical to 0.3.0.

## 0.3.0 (levels, optional neural embeddings, doctor probes the extracted-text copy)

- `status` and `doctor` show each library's **level** (1 = word matching + sgrep, 2 = with neural embeddings), see "Levels, and optional neural embeddings" below.
- Optional **neural embeddings**: an `embedding` block points the search at any OpenAI-compatible `/v1/embeddings` endpoint (local or hosted); off unless configured, sgrep stays the default and the fallback; with no block every output is identical to 0.2.8 except the new `level` line. `index` embeds incrementally (a hosted endpoint needs `--yes` after a dry-run estimate; a `sensitive` library accepts private-network endpoints only), `Library.searchAsync` is the new async path.
- `doctor` no longer reports a false semantic error for a library of Word / Excel / PDF / CSV files: it probes the same folders a search uses (text folders and the extracted-text copy), and says `no extracted text yet: run nexus-librarian index <id>` when that copy is missing.
- Kill switch: `LIBRARIAN_EMBEDDING=off`.

## 0.2.8 (pictures: never fewer than the plain reading)

- With `images: true`, 0.2.7 could return fewer pictures than 0.2.6 for a Word file with text boxes (in some files none): the pictures it added were written without declaring the DrawingML prefixes, which Word's own files do not declare at the document root, so the converter read them as nothing while the copies it had read before were taken out.
- Now the result never holds fewer pictures than the plain reading of the same file: when the shape reader changed the document text, the plain reading runs too and any picture only it found is added (a warning says "N picture(s) were read the plain way because the shape reader missed them"), and a copy is taken out only when the same picture was actually added in its place.
- Pictures in text boxes written the way Word writes them (inside `mc:AlternateContent`, a drawing group or a canvas, a nested `mc:AlternateContent`, a VML copy, a picture fill, single-quoted attributes, boxes in table cells) are returned with `inTextBox: true`. The text is unchanged.

## 0.2.7 (pictures in text boxes and shapes, field fixes)

- Numbered lists keep counting across a picture: a list that a picture interrupts continues with the next number instead of starting again at 1.
- With `images: true`, a picture inside a text box is returned once, anchored to the paragraph that hosts the box, with `inTextBox: true` (also when the box is written with a VML copy, or only as VML).
- A shape filled with a picture is returned as a picture with `shapeFill: true` and the drawing's description as alt text; inside a drawing group it carries the group fields like any picture of the group.
- A `wpg:pic` that wraps a `pic:pic` is read through the inner picture.
- Pictures written as VML (`w:pict > v:shape > v:imagedata`), and a plain picture written as `mc:AlternateContent`, are returned in their paragraph (before, the converter visited them but nothing placed them).
- A reference to a picture part that is not in the file no longer fails the whole file as `failed:corrupt` (with `images: true`): the other pictures are returned and a warning says "N picture reference(s) point at a part that is not in the file".
- The warning "N picture file(s) in the package are not in the document body" now counts only media that no element of the body points at; a picture the body points at but this reader does not follow is named by its own warning.

## 0.2.6 (drawing groups, field fixes)

- A drawing group is read whichever picture element its pictures use (the DrawingML picture or the group namespace's own), and the pictures of a group inside a group are returned too (without a box).
- When a group references pictures but none can be read, the warning says so: "N picture(s) in a drawing group could not be read", instead of the general "not in the document body" line.

## 0.2.5 (pictures inside drawing groups)

- With `images: true`, pictures placed inside a Word drawing group (a main picture with an inset detail, for example) are returned like any other picture, each once, in order, with the group's anchor. Each carries `group: { id, index, count, box? }`; `box` is the picture's place inside the group as fractions of the group's box.
- A warning says so when a group's pictures could not be returned.
- This page now says what the browser entry exports: `extractBytes` and `passagesFromMarkdown`; the result carries `markdown`.

## 0.2.4 (pictures)

- `extractBytes(input, { images: true })` returns the pictures embedded in Word and PDF files (bytes, media type, sha256, size, alt text) with an anchor to the line or page they belong to. Nothing changes when the option is off.

## 0.2.3 (document reader for browsers)

- New entry point `@nexus-cortex/librarian/extract`: the same Word, Excel, PDF and CSV reader the CLI uses, as a browser-safe ES module (`extractBytes`, `passagesFromMarkdown`, `locForLine`, `locForRange`). The Node entry and the CLI behave exactly as in 0.2.2; extractor versions are unchanged, so no library is re-read. See "Reading documents in a browser" below.

## 0.2.2 (page counts)

- A PDF page with a little text (1 to 24 characters, for example a title page) was counted as "no text layer" although its text was indexed. Pages are now `text`, `sparse` or `empty`: only a page with NO text counts as unindexed and makes the file partial; sparse pages are indexed and listed on their own line (`pages with very little text: N`), because a scanned page that carries only a page number looks the same. PDFs are re-read once by the next `nexus-librarian index <id>` run.

## 0.2.1 (field fixes)

- A citation no longer names a page that contributes no text to the passage: a PDF whose first page has no text layer used to cite `p.1-2` for a sentence on page 2; it now cites `p.2`. Stored libraries pick the new page ranges up at the next `nexus-librarian index <id>` run (read from the extraction cache, no re-extraction).
- `search --json` hits and `ask --json` sources of a document carry `open` (`{ path, page | sheet + range, hint }`), as the tool results already did.

## 0.2.0 (Word, Excel and PDF files)

- Word (`.docx`, `.docm`, `.dotx`), Excel (`.xlsx`, `.xlsm`), text PDFs and `.csv` / `.tsv` files are read. They are extracted once, by `nexus-librarian index <id>` (also on `add` and `refresh`), never during a search; a search that meets files not yet extracted says how many and names the command.
- Citations name the place in the original: `Quality Manual.pdf, p.7`, `Work Instruction 14.docx › 4 Calibration › 4.2 Gauges`, `Parts List.xlsx › Parts!A12:F18`. Search and answer JSON gain `loc`, `cite`, `open` and `notExtracted`; nothing was removed.
- `status` and `doctor` show coverage per format (extracted, protected, failed with the reason, pages without a text layer) and never call coverage complete when something was skipped.
- Limits of this version: no OCR (scanned pages are counted, not read); a two-column PDF page is read across both columns; tables inside PDFs are not detected; legacy `.doc` / `.xls` / `.ppt` and `.pptx` are not read; PDF reading needs Node.js 22 or newer.
- Upgrading from 0.1.x: the stored index is rebuilt once. Existing libraries keep their file-type lists: to add the new types, `remove <id>` and `add <folder> --id <id> --ext .md,.txt,.docx,.xlsx,.pdf` (only the index is rebuilt; documents are never touched). New libraries include them by default.
- Untrusted files: archives are size-, count- and ratio-limited while they are unpacked, entity expansion is off, macros are never read, password-protected files are reported and never opened.

## 0.1.2 (field fixes)

- `ask --json` and `search --json` print ONE JSON object: `ask` → `{ answer, sources, hits, searched, notSearched, better? }`, `search` → `{ hits, searched, notSearched, better? }` (0.1.0 / 0.1.1 printed a bare array for `search`; through `cortex ask --json` the flag used to be swallowed and plain text printed).
- The built-in `cortex-docs` library is part of `--all` (every registered library), is listed in `notSearched` / "Not searched from here" marked `(built-in)` when a library of yours is in scope, and when the out-of-scope built-in docs match the question as strongly as the passages found, a line says `The built-in nexus-cortex docs also match this question (<file>): ask them with --corpus cortex-docs.` The default scope is unchanged.
- `add` on a folder with nothing indexable says `NOTHING TO INDEX` in the dry run and in the real add (exit 3 both ways; nothing registered without `--force`).
- A configuration file reached by two paths (a project folder that is the home folder, a symlink, `LIBRARIAN_CONFIG` pointing at the user file) is read and listed once by `doctor` and `scope`.

## Reading documents in a browser

`@nexus-cortex/librarian/extract` reads a Word, Excel, PDF or CSV file that a page already holds in memory (a file input, a drop, a `fetch`). Nothing is uploaded and nothing touches a disk; there is no cache. The result is the one the CLI's own reader (an internal function, not part of the package's public exports) produces for the same bytes. The package exports `extractBytes` and `passagesFromMarkdown` from `@nexus-cortex/librarian/extract` (the `exports` map has only `.` and `./extract`; the main entry has no extract function). The result carries `markdown` (normalized, with `<!-- p:N -->` / `<!-- sheet:X range:A1:B3 -->` markers), `status`, `pageStatus` (`text`, `sparse`, `empty`), `meta`, `warnings`; it has no `text` and no `passages` field: cut the passages with `passagesFromMarkdown(markdown, name)`.

```js
import { extractBytes, passagesFromMarkdown } from '@nexus-cortex/librarian/extract';

const bytes = new Uint8Array(await file.arrayBuffer());
const r = await extractBytes({ name: file.name, bytes });          // never throws for a bad file
if (r.status === 'ok' || r.status === 'partial') {
  for (const p of passagesFromMarkdown(r.markdown, file.name)) console.log(p.loc, p.text);   // loc: page, or sheet + range, or heading path
} else console.log(r.status, r.reason);                            // 'protected', 'unsupported', 'failed:corrupt', ...
```

- The format comes from the file name's extension, confirmed by the first bytes, as on Node. `.md` and `.txt` are not documents to extract: `extractBytes` returns `unsupported` for them, as the CLI does; chunk their text with `chunkText`.
- `extractBytes(input, opts)` takes the same limits as the CLI's `extract` block (`maxFileMB`, `maxPages`, `maxTextKB`, `timeoutSec`, `maxRows`, `docx` / `xlsx` / `pdf` / `csv` switches), plus the opt-in picture options (see Images below).
- Each format's reader is a separate chunk, loaded on the first file of that type: a page that only reads Word files never downloads the PDF code (about 1.4 MB minified, the PDF library itself). The files are self-contained ES modules (the libraries are bundled in), so a Vite or webpack app needs no extra setting.
- PDF reading needs a browser with the global `Iterator` (Chrome 122, Edge 122, Firefox 131, Safari 18.4 or newer); in an older one a PDF comes back `unsupported` with that reason and Word, Excel and CSV files still work. As in the CLI: no OCR, and a scanned page is reported `empty`.
- Reading runs on the page's main thread; consider a Web Worker for large files.

## Images

Pictures embedded in a Word or PDF file can be returned with their place in the text. It is opt-in: without the option the result is exactly what it was before (no `images` field; Word still reports "N embedded image(s) not extracted").

```js
const r = await extractBytes({ name, bytes }, { images: true, maxImages: 100, maxImageBytes: 8 * 1024 * 1024 });
for (const im of r.images) {           // document order
  // im: { id, index, mediaType, bytes, sha256, width?, height?, name?, alt?, anchor, group?, inTextBox?, shapeFill?, crop?, placed?, wrap?, drawnShapes? }
  const url = URL.createObjectURL(new Blob([im.bytes], { type: im.mediaType }));
  const lines = r.markdown.split('\n');
  console.log(im.anchor.line, lines[im.anchor.line - 1]);   // the text line the picture follows
}
```

- `images: true` is an option of `extractBytes` (the CLI's internal reader takes it too; a result with pictures is never read from or written to the text cache). `maxImages` (default 100) and `maxImageBytes` (default 8 MiB) skip what is over the limit with a warning; nothing throws. Other formats (Excel, CSV) return `images: []`.
- `id` is `img-` plus the first 12 hex digits of `sha256`; a picture used again gets `-2`, `-3` (two entries, same hash). `index` is the 0-based position in the list. `width` / `height` come from the file header (PNG, JPEG, GIF, WebP, BMP), no decoding. `name` is the entry name inside the document without folders (Word). `alt` is the document's description for the picture, when it has one.
- `anchor.line` is a 1-based line of `markdown`, the same numbering the passage locators use. Word: the last text line of the paragraph, heading, list item or table row that holds the picture; for a paragraph with only the picture, the last line of the text before it; `0` if the picture starts the document. `anchor.nextLine`: the first line of the next block of text (the text the picture comes before), absent when none follows. `anchor.paragraphIndex`: 0-based index among the top-level body elements (paragraph, heading, list, table), counting a paragraph that holds only the picture. `anchor.page`: the page hint, when the file carries layout page marks. The text itself is identical with and without the option.
- Word, pictures in a drawing group (several pictures drawn as one object, usually a small detail picture over a main one; also the form Word saves with an `mc:AlternateContent` wrapper, returned once, not twice): each is returned like any other picture, in document order, in the group's own order, with the SAME `anchor` as the group's paragraph. Each carries `group: { id, index, count, box? }`: `id` = the group's 1-based running number in the document, `index` = the picture's 0-based position in the group (the first is usually the main picture; counted over all pictures the group declares, so a gap means one was not returned), `count` = pictures in the group.
- `group.box` = `{ x, y, w, h }`, fractions 0..1 of the group's width and height (`x`, `y` = top left), read from the group's child offsets and extents, so an inset can be redrawn over the main picture; absent when the file does not carry them (and for a picture in a group nested in the group). A group none of whose pictures can be returned is named in a warning (`N picture(s) inside a drawing group not extracted`).
- Word, pictures inside a text box come back once, anchored to the paragraph that hosts the box (the same anchor as a picture in that paragraph), after the pictures that precede the box there, with `inTextBox: true`. A shape whose fill is a picture comes back as a picture with `shapeFill: true` and the drawing's description as `alt` (inside a drawing group it also carries `group`). VML pictures are returned too. A reference to a picture part that is not in the file is dropped with a warning instead of failing the file.
- Word, how a picture is shown, as data (opt-in, with `imageDetail: true`; see 0.7.3 above): `crop` (what the author cut away, as fractions of the stored picture), `placed` (the size in millimetres), `wrap` (`inline` or `float`) and `drawnShapes` (arrows, lines and boxes in the paragraph that are not carried). Without the option none of these fields exists.
- Word returns PNG, JPEG, GIF, WebP, BMP and SVG as stored. Other types (EMF, WMF, TIFF) are skipped with a warning that names the type and count; a linked (external) picture has no bytes and is reported in a warning; picture files in headers and footers are not placed and are counted in a warning.
- PDF: embedded raster pictures are decoded to pixels by the PDF library and returned as PNG (`mediaType: 'image/png'`), with no canvas, in Node and in the browser (the PDF reader then turns off the browser's OffscreenCanvas and ImageDecoder paths for that file). `anchor.page` is the 1-based page; `anchor.line` is the first text line of that page (`0` if the page has no text); `anchor.bbox` is `[x0, y0, x1, y1]` in PDF points, origin at the bottom left (use it to order pictures on a page: larger `y1` is higher). A picture painted twice on a page is returned once. Pictures under 24 px on a side (icons, rules, bullets) are skipped and counted in a warning. A scanned page is one big picture: it comes back as a picture, with no text (OCR is not part of this package). Pictures are decoded at their full size, so a page with a very large picture needs the memory for it.

## Set up a library from a directory (by you or by your agent)

```
nexus-librarian add ~/work/handbook --dry-run     # preview: files, passages, what is skipped; writes nothing
nexus-librarian add ~/work/handbook               # register it in ~/.cortex/corpora.json and build the index
nexus-librarian scope                             # which corpora a question from HERE would search (and which it would not, and how to reach them)
nexus-librarian scope <id> --everywhere           # change where an EXISTING library is searched from (--local = only from inside its folder)
nexus-librarian status [--json]                   # every library: root, in scope here, everywhere, files, last indexed, file types left out
nexus-librarian refresh [id]                      # incremental re-index        nexus-librarian remove <id> [--delete-index]
```
Options of `add`: `--id x` (default: the directory name in kebab-case, made unique), `--title t`, `--ext .md,.txt` (default `.md .mdx .txt .rst .adoc .html .htm .docx .xlsx .pdf .csv .tsv`), `--exclude a,b` (names, relative paths or `*` globs), `--project` (register in `<dir>/.cortex/corpora.json`, read when you work from that directory, instead of the global file), `--everywhere` (answer from every directory, not only from inside this one: a company-wide library such as SOPs; MCP: `everywhere: true`), `--dry-run`, `--force`, `--json`. The agent does the same through the MCP tools `corpus_add` / `corpus_remove` / `corpus_refresh` (it is told to call `corpus_add` with `dry_run: true` first and show you the counts). The setup functions (`addCorpus`, `removeCorpus`, `refreshCorpus`, `describeScope`) are exported from the package.

**It only ever reads your documents and writes its own registry (`corpora.json`, replaced atomically; a corrupt file is never overwritten) and its own index (`~/.cortex/librarian/<id>/`).** Refused as a directory: a missing or unreadable path, a file, the filesystem root, your home directory itself (or a directory containing it), `~/.ssh ~/.gnupg ~/.aws ~/.kube ~/.docker ~/.azure ~/.password-store ~/.config/gcloud ~/.cortex`, and system directories (`/etc /proc /sys /dev /boot /bin /sbin /lib* /run /root /usr/bin /usr/lib* /var/lib …`, the bare `/usr /var /opt /tmp /mnt /srv /home …`, the Windows system and program directories). Skipped while indexing: dot-directories, `node_modules .git dist build .venv venv __pycache__ .cortex`, whatever `--exclude` names, everything a git work tree ignores (`.gitignore` files from the work-tree top down plus `.git/info/exclude`, read in pure Node — git is never run; no global excludes file, no negation inside an ignored folder), symlinks (never followed), files over 2 MB, and secret-looking files whatever the extension list says (`.env*`, `*.env`, `*.pem`, `*.key`, `id_rsa*`/`id_ed25519*`, `credentials*`, `secrets*`, `*.p12 *.pfx *.kdbx`, `.netrc` …) — the counts are in the summary. More than 5,000 candidate files or 200 MB of text is refused without `--force`.

**Where it is searched from (0.1.1).** `add` ends with two lines: where the library will be searched from (by default only from inside its folder; from the folder you ran `add` in, what a question still searches) and the exact ways to reach it from elsewhere (`--everywhere`, `scope <id> --everywhere`, `--corpus <id>`, `--all`). Every `ask` / `search` / `corpus_search` / `corpus_answer` result states which libraries were searched and names the registered ones that were not; `corpus_search` returns `{ searched, notSearched, note, hits }`. When the passages found are weak and a library that was not searched (the built-in docs included) matches the question clearly better, one more line says so with the flag to use. Libraries made by `add` match with word-ending folding (`stem`) and a 0.35 coverage floor by default (measured on the package eval set: hit@6 16/16 and 0 of 8 off-topic questions fire, unchanged); hand-written entries keep exact words and 0.5 unless they say otherwise. Files left out only because of their type (PDF, Word, Excel are not extracted in 0.1.x) are counted by extension at `add` (dry run and real), `refresh`, `status` and `doctor` (`not indexed — unsupported type: 191 .docx, 85 .pdf …; this version reads …`); a folder that yields no indexable file exits 3 with `NOTHING TO INDEX` and registers nothing (unless `--force`); Office lock files (`~$…`) are skipped silently.

**Directory scoping.** A corpus made by `add` remembers its `root`. A question without `--corpus` searches the corpora whose root contains the current directory (deepest first) plus any older hand-written corpus (no `root`) and any corpus added with `--everywhere` (both always in scope). From a directory none of your corpora covers, only the built-in docs answer; `--all` (MCP: `all: true`) searches every corpus of yours. `nexus-librarian scope` and `list` show what is in scope. A configuration with no `root` fields behaves exactly as before.

**Read-only switch.** With `LIBRARIAN_READONLY=1` the four configuration tools (`corpus_add`, `corpus_scope`, `corpus_refresh`, `corpus_remove`) are not registered on the MCP server and `add`, `remove` and `refresh` refuse (the harness sets it for sub-agents). Exit codes: 0 ok, 1 unexpected error, 2 usage, 3 refused or failed precondition (nothing configured, refused path, over the cap, corrupt registry, read-only). Known gap: when `sgrep` is installed it reads the whole directory for its own local cache (it skips dot-files but not, say, `credentials.txt`); hits in files the librarian did not index are discarded, so nothing secret-looking is ever returned, but set `"semantic": false` on a corpus to keep sgrep away from it.

**Search runs off the host's event loop.** When the MCP server is embedded in a host process (the harness runs it in-process), `corpus_search` and `corpus_answer` are computed in a worker thread (`dist/searchWorker.js`, started on the first search, never keeps the process alive): index loading, the BM25 build and the `sgrep` child process are synchronous work that froze a terminal UI for seconds on a large corpus. The worker keeps the indexes warm between calls; `corpus_add` / `corpus_remove` / `corpus_refresh` (run in the host as before) tell it to drop them. The tools return the same JSON either way. Package-level environment variables (not harness levers): `LIBRARIAN_NO_WORKER=1` (or `true`) runs everything inline in the calling thread, as before; `LIBRARIAN_WORKER_TIMEOUT_MS` (default `30000`) is how long a search may take before the tool returns an error and the worker is restarted. A worker that cannot start (no `dist/searchWorker.js`, as in a TypeScript checkout) or that dies twice in a row makes the call run inline instead; a worker that dies once is replaced and the call retried. `nexus-librarian` on the command line and a `Library` passed to `createLibrarianMCP(lib)` always run inline.

## Is semantic search working?

Finding passages has two legs: word matching (always works, nothing to install) and an optional semantic leg that asks the harness's `sgrep` once per library folder. When `sgrep` is missing, fails or is too slow, the search silently falls back to word matching, so `doctor` tells you:

```
nexus-librarian doctor [--corpus ID] [--all] [--json]
```
`doctor` lists EVERY registered library with one of `ok`, `absent`, `timeout`, `error`, `semantic search off by choice` or `not checked here (out of scope; use --all)`, prints the configuration files it read, and its last sentence says how many of how many were checked (`… for 1 of 3 registered libraries (a). Not checked: b, c …`). For each library checked (in scope, the same rule as `scope`; `--all` = every library, the built-in docs included; `--corpus ID` = one) it prints how many files are indexed and whether the index was rebuilt just now, which `sgrep` it found (or "not installed"), and the result of one probe search per folder with a fixed neutral question: state, milliseconds and number of hits. A library with `"semantic": false` prints "semantic search off for this library". The semantic leg is either `ok` or degraded in one of three ways:

- `ok` — sgrep answered in time (even with 0 hits: it is the answering that is checked).
- `absent` — no `sgrep` was found (`$SGREP`, `~/.cortex/bin`, `~/.local/bin`, `/usr/local/bin`).
- `timeout` — sgrep did not answer within the limit (8 s). Typical cause: a stock sgrep 0.3.0 rebuilds the whole folder's index after every change; only the pinned incremental build (`cortex tools install`) updates it in place.
- `error` — sgrep exited with an error or printed something that is not a result list.

`doctor` probes the folders a search asks sgrep about: the library's folders that hold text files, plus the extracted-text copy of its Word, Excel, PDF and CSV files (`<store>/<library>/mirror/`, made by `index`; marked `(extracted-text copy)`), one result per folder. A folder that holds only such documents is listed as `not probed` (sgrep cannot read a .docx; those documents are searched through the copy), and a library whose documents are not extracted yet says `no extracted text yet: run nexus-librarian index <id>` instead of reporting an sgrep error (`--json`: `notProbed`, `extractedText`).

A degraded library gets a plain sentence (what it means and what to do); results from it use word matching only. **Exit code 0** when every library is ok or off by choice, **1** when any library is degraded (3 for an unknown `--corpus`), so a script can gate on it. `cortex librarian status` shows the same verdict as one line. `LIBRARIAN_SGREP_TIMEOUT_MS` (default `8000`) sets the limit for one sgrep run, in searches and in `doctor` alike (a package-level variable, not a harness lever). `corpus_search` / `corpus_answer` and `search --json` keep their output exactly as before; `doctor` is the one place the leg's state is reported (the worker thread that serves the MCP tools keeps its own record, which `doctor` does not read: it runs its own probe in the calling process).

## Levels, and optional neural embeddings

`status` and `doctor` end each library's block with one line, its **level**, worked out from what the search legs are really doing:

```
level: 1 (word matching + sgrep ok)                          sgrep answered the probe (status says "sgrep installed": it runs nothing)
level: 1 (word matching only: sgrep absent)                  also: sgrep timeout / sgrep error / semantic search off for this library
level: 2 (word matching + neural embeddings ok)              the embedding leg below answers (status says "ready": vectors match, endpoint not probed)
level: 1 (word matching + sgrep ok; neural embeddings timeout)   a configured embedding leg that does not answer, and what answers instead
```
`nexus-librarian status --json` and `doctor --json` carry the same as `level` (1 or 2) and `levelNote` (the text inside the brackets) per library.

**Neural embeddings (optional, off unless configured).** With an `embedding` block the search also asks any OpenAI-compatible `/v1/embeddings` endpoint (a local server such as Ollama or llama.cpp, or a hosted one) for the meaning of the passages and of the question, so a question that shares no word with the passage that answers it can still find it. Without the block nothing changes: every output (CLI, `search --json`, MCP tools and their schemas, `doctor`, `status`) is exactly what it was before, apart from the `level:` line.

```
{ "embedding": { "provider": "openai-compatible",          // the only provider
                 "baseUrl": "http://127.0.0.1:11434/v1",   // required; POST {baseUrl}/embeddings
                 "model": "nomic-embed-text",              // required
                 "apiKeyEnv": "MY_EMBEDDING_KEY",          // the NAME of an environment variable (never the key); sent as a bearer token, never logged or stored
                 "dimensions": 768,                        // optional: asked for from the endpoint, and checked in the reply
                 "queryPrefix": "search_query: ",          // optional, for models that want one
                 "documentPrefix": "search_document: ",    // optional
                 "batch": 32,                              // passages per request when indexing (default 32)
                 "timeoutMs": 4000,                        // default 4000 for a question, 30000 for an indexing batch; when set it is the limit of both
                 "quantize": "int8",                       // "int8" (default: a quarter of the size, within about 0.01 of float32) or "float32"
                 "semanticMin": 0.30 },                    // passages scoring below it are not neural hits (default 0.30; each model needs its own: calibrate with `eval`)
  "semantic": { "engine": "auto" } }                       // auto (default) | sgrep | embedding | both
```
The block can also sit inside one library (`"embedding": { "model": "…" }` overrides the top-level fields for that library; `"embedding": false` switches it off there). A library with `"semantic": false` uses neither leg.

- **Build the vectors:** `nexus-librarian index [id]` embeds the passages that have no vector yet and reuses every unchanged one (a second run sends nothing; an edited file re-embeds only its changed passages; moving the folder re-embeds nothing). Progress goes to stderr. An interrupted run keeps what it embedded and the next run continues. `--force` embeds everything again. `add` and `refresh` do not embed: run `index` afterwards (`doctor` and `status` say how many passages wait: `stale 3 of 40`).
- **What leaves the machine.** An endpoint on this machine or a private network (loopback, 10/8, 172.16/12, 192.168/16, link-local, `*.local`, `*.localhost`; judged by the host name only, no DNS lookup) is used as is. Any other endpoint makes `index` print an estimate (passages, characters, roughly tokens; never a price) and stop with exit code 3 until you pass `--yes`; `index --dry-run` prints the estimate for any endpoint and sends nothing. A library marked `"sensitive": true` accepts only a private-network endpoint, for indexing AND for questions, and `--yes` does not change that. Changing the endpoint host of stored vectors to one off the private networks also needs `--yes`, and a question is never sent to a host other than the one the vectors were built against until `index` has been run for the new host.
- **The search** (`search`, `ask`, `eval`, the MCP tools, from the CLI, a host process or the worker thread): the question is embedded once, the stored vectors are scanned flat (no vector database), and the best passages are fused with the word-matching ones by the same rank fusion. With `engine: "auto"` the neural leg REPLACES sgrep while it answers; when it does not (the endpoint is down, slow, answers with vectors of another length, the model changed, no vectors built yet) sgrep takes over if it is installed, otherwise word matching alone, and the fallback is recorded and reported: `doctor` shows it, and `search --json` carries a `note` (the MCP `corpus_search` result has it in its `note`, `corpus_answer` ends with it). The `note` appears only when an `embedding` block applies and its leg did not fully answer. `engine: "embedding"` never starts sgrep; `engine: "both"` fuses the two semantic legs; `engine: "sgrep"` ignores the block. Passages that have no vector yet are still found by words.
- **Stored vectors** (`<store>/<library>/`, mode 0600): `vectors.bin` (16-byte header, then one row per passage, int8 or float32, keyed by `sha1(file, heading, text)`, not by the passage number that shifts when a heading is inserted) and `vectors.meta.json` (`model`, `endpointHost`, `dim`, `quantize`, `count`, `keys`, `prefixes`, `builtAt`, `buildId`). A different model, dimension, document prefix or endpoint host makes the vectors unusable: nothing is sent to the endpoint, searches fall back as above and `doctor` says `reindex` (run `nexus-librarian index <id>`, which reuses the vectors when only the host changed). A damaged or half-written pair is unusable too, never wrong results.
- **`doctor`** runs one real embedding call (the fixed probe question) per library whose vectors match and shows `ok`, `timeout` or `error` with the time and the model; `reindex`, `absent`, `stale n of m` and `off` need no call. A configured embedding leg that does not answer degrades the library (exit code 1) even when sgrep answers in its place.
- **Switch:** `LIBRARIAN_EMBEDDING=off` (also `0`, `false`, `no`) makes the package ignore every `embedding` block: no embedding call, no stored vector read, today's Level 1 behaviour (a note says so). Its other variables are the ones above (`LIBRARIAN_SGREP_TIMEOUT_MS`, `LIBRARIAN_NO_WORKER`, `LIBRARIAN_WORKER_TIMEOUT_MS`, `LIBRARIAN_READONLY`, `LIBRARIAN_CONFIG`); the key variable is the one YOU name in `apiKeyEnv`.
- **Not checked against a real service in this release's tests:** the endpoint is a fake server on 127.0.0.1 with deterministic vectors. Calibrate `semanticMin` on questions of your own (`nexus-librarian eval cases.tsv`) before relying on a model; sgrep's floors (0.30 / 0.50) do not transfer to another model.

## Document metadata

A library of controlled documents (SOPs, work instructions, forms) carries a header block on every document: process / document number, issued and effective dates, revision letter, revised date, approved by, owner, replaces, department, class, status. With a `metadata` block the package reads it once, at `index` / `refresh` time, and every hit and every `documents()` row carries it, so a search server can show the revision next to a passage and filter by it. **Opt-in: with no `metadata` block nothing changes** (no new key in any output, no new line, no file in the store, no sidecar is looked for).

**What is read, from where.** `sources` is the order they are asked in; for each field the first source that has a value wins.

| source | what | for |
|---|---|---|
| `sidecar` | `<file>.meta.json` next to a document, or one `library.meta.json` at the library's folder (below) | any file |
| `header` | the header and footer parts of a Word file (`word/header*.xml`, `footer*.xml`): a bordered header table is kept as a table (merged and multi-line cells, a line written with tab stops is one row of cells) | `.docx` `.docm` `.dotx` `.dotm` |
| `page1` | page 1 of a PDF (cells split where the columns are); for a Word file with no header block, the first table and the first lines of the body; for a text file, its first lines (a `\|` table is a table, front matter `status: draft` works) | `.pdf`, Word, `.md` `.txt` `.rst` `.adoc` `.html` |

(The extraction that makes a document searchable already put the Word header into the text as one flattened note at the end of the document, `Header: Process No QMS-1042 Revision B ...`, so a header could always be FOUND by its words; what it could not do is say which cell is a label and which a value. The metadata reader works on the table itself and does not change the extracted text.) Excel and CSV files have no header source: give them a sidecar.

**The block** (top level of `corpora.json` = every library; inside a library = that library, over the top-level one field by field; `"metadata": false` = none for that library; `"metadata": true` or `{}` = on with the defaults):

```json
{ "metadata": {
    "sources": ["sidecar", "header", "page1"],
    "dateOrder": "mdy",
    "fields": {
      "doc_id":   { "labels": ["Process No", "Document No", "Doc ID"], "pattern": "[A-Z]{2,5}-\\d{3,6}" },
      "revision": { "addLabels": ["Issue Letter"] },
      "review_due": { "labels": ["Next Review"], "type": "date" },
      "owner": false
    },
    "placeholders": ["to be assigned", "/^pending\\b/"],
    "statusMap": { "Released": "effective", "Awaiting sign-off": "in_review", "Out of date": "superseded" },
    "classMap":  { "Work Instr.": "work instruction", "Quality Manual": "QMS" }
  },
  "corpora": [
    { "id": "sops", "paths": ["/srv/sops"], "extensions": [".docx", ".pdf", ".md"] },
    { "id": "legal", "paths": ["/srv/legal"], "metadata": false } ] }
```

- **`fields`**: the built-in fields are `doc_id`, `title`, `class`, `department`, `revision`, `effective_date`, `revised_date`, `issued_date`, `issued_by`, `approved`, `owner`, `replaces`, `status`, each with default labels (`doc_id`: Process No, Document No, Doc No, Doc ID, Document ID, Process ID, Procedure No, SOP No, Form No, Control No ...; `revision`: Revision, Rev, Rev Level, Revision Level ...; `effective_date`: Effective Date, Effective, Eff Date ...; `revised_date`: Revised Date, Revision Date, Last Revised, Revised ...; `approved`: Approved, Approved By, Approver; `replaces`: Replaces, Supersedes, Supercedes; `status`: Status, Document Status ...; the full lists are `DEFAULT_FIELDS`). Labels are case-insensitive; a trailing colon does not matter and `No.` / `No` / `Number` / `#` are one word. A field of your own (`review_due` above) is any name of letters, digits and `_`. Per field: `labels` (the label texts: REPLACES the defaults of that field), `addLabels` (added to the defaults or to yours), `pattern` (a regular expression the value must match: with a capture group 1 that group is the value, else the whole match; it also picks `QMS-1042` out of `QMS-1042 Rev B`; not anchored unless you anchor it; with the default `patternMode: "require"` a value that does not match is not used), `patternMode` (`require` (default) or `prefer`: with `prefer` a labelled value that does not match the pattern is KEPT and the field is listed in `meta.patternMiss`; for a pattern that may be too narrow, so a too-narrow pattern costs a flag and not the id; a value that matches is cut to the match as before), `unlabelled` (only `doc_id` and `title`, value `"first-cell"`: see "An id and a title with no label" below), `type` (`string`, `date` or `revision`; dates and the revision have their own types already). `"owner": false` switches a field off. A label is claimed by one field only (the first in the order above).
- **`placeholders`** are texts that mean "not filled in", ADDED to the built-in ones (zero-only numbers `000` and `0-000`, `XXX` / `###` / `____`, `TBD`, `TBA`, `N/A`, `none`, date templates such as `MM/DAY/YEAR`, `MM/DD/YYYY` and `DD-MON-YYYY`, `{{anything}}`, `[Anything]`, `{anything}`, `<anything>` as the whole value, Word's `Click or tap here to enter text.`). A plain text is compared with the whole value, case-insensitively; `/regex/flags` is a regular expression. `"defaultPlaceholders": false` turns the built-in ones off. **A placeholder is never reported as a value**: the field is not set, and its name is listed in `meta.placeholders` (a revision `0` or `00` is a value, a doc_id `000` is not).
- **`statusMap`** (raw status text to `draft`, `in_review`, `effective`, `superseded`) and **`classMap`** (raw class text to `QMS`, `SOP`, `work instruction`, `form`, `guide`, or your own) are laid over built-in maps (`active`, `current`, `released` = `effective`; `under review` = `in_review`; `obsolete`, `retired` = `superseded`; `wi` = `work instruction` ...); keys are case-insensitive; a text with no entry stays as written.
- **`dateOrder`**: `mdy` (default, `03/04/2025` = 4 March 2025), `dmy` or `ymd`. A date that is impossible that way but possible the other way (`13/04/2025` under `mdy`) is read the other way; a year first (`2025-03-04`), a compact `20250304` and a written month (`4 March 2025`, `Mar 4th, 2025`) are never ambiguous. A date that cannot be read is NOT set (its text is kept in `raw`).
- **Revisions** are normalised to an upper-case letter or number token: `Rev. b`, `REVISION: B (03/04/2025)` and `B` are `B`; `Draft` and `Original issue` are not tokens (not set, kept in `raw`).
- A revision-history table (`Rev | Date | Description | Author`) is not read as the document's header.

**The reading** (`readHeaderBlock(text | blocks, settings?)` is exported for your own use): label / value pairs from `Label: value` lines (several on one line), `label | value` table cells (two columns, four columns, a row of labels over a row of values, merged and multi-line cells, a label alone on a line with its value on the next), and, at the start of a short line, a label followed by a value of the right SHAPE with no colon (`Revision B Effective Date 03/04/2025`: a date, a revision token or your `pattern`). A value that is spelled like a label (`Status | Effective`) is a value when nothing follows it. Everything else in a header (a company name, `Page 1 of 3`, a logo cell, unknown labels) is ignored.

**The sidecar.** `Manual.docx.meta.json` next to a file, or one `library.meta.json` in the library's folder mapping paths (relative to it, with `/`) to fields; the file's own sidecar wins field by field; a key starting with `$` or `_` is ignored. Values go through the same rules as a header (dates, revision, maps, placeholders), so `"03/04/2025"` and `"rev b"` are fine:

```json
{ "Quality Manual.docx": { "doc_id": "QMS-0001", "revision": "B", "status": "effective", "effective_date": "2025-03-04" },
  "Archive/Old Manual.pdf": { "status": "superseded" } }
```

**An id and a title with no label.** Some layouts write the first cell of the header table as `QPP-075-1 Control of Documents Issued by: Example Co Quality ...`: the id and the title have no label of their own. `unlabelled: "first-cell"` reads them from the start of that cell (the first cell or first line of the block, in the source the block comes from). From 0.6.4 the pattern is also looked for in the other cells of the first table of the header block (the id alone in the last cell of a row), and `Rev. C` with no colon is the revision when no `Revision:` label exists. From 0.6.3: an id that is not at the start of the cell (`Issued by: QA QPP-083-1-F1 Revision: A`) is found with the same pattern anywhere in the cell (no title is taken from such a cell); an id alone in its cell or tab stop takes the title from the next text cell of the row; and a label glued to the text before it with no separator (`Quality ManualEffective 9/1/2026`) is read as a label:

```json
{ "metadata": { "fields": { "doc_id": { "pattern": "([A-Z]{2,5}-\\d{2,6}(?:-\\d+)?)", "unlabelled": "first-cell" }, "title": { "unlabelled": "first-cell" } } } }
```
`doc_id` takes its value from the START of the cell with its own `pattern` (capture group 1, else the match; the pattern must match at the start, must not be anchored at the end and must cover the whole id: `QPP-075` of `QPP-075-1` is the pattern being too narrow, and nothing is read); `title` takes what follows the id, up to the first known label: `Issued by:` (a label with a colon), `Effective 03/04/2025` and `Revision B` (a date or revision label followed by its value, or standing at the very end of the cell), or a line break. A word that is also a label, as in `Approved Supplier List`, stays in the title unless it has a colon. A cell that does not start with an id (a company name) gives nothing. A LABELLED value of the field wins over the unlabelled one, and a real unlabelled id beats a placeholder. The provenance is the source (`header`, `page1`) and `raw` is the first line as written. Without the option nothing is read from a first cell.

**Forms and templates.**

- **`Date` is a label of `effective_date` for a form that has no `Effective` label.** When no source has a label of effective_date at all (`Effective`, `Effective Date`, `Eff Date` ... or your own), the header is read again with `Date` as one; an `Effective Date: MM/DD/YYYY` (template text) or `Effective: after the audit` counts as "has the label" and `Date` is not used. Not with labels of your own for the field (`labels` replaces the defaults, `Date` with them); `addLabels` keeps it.
- **`meta.blank_template: true`** when the doc_id and EVERY date field (effective_date, revised_date, issued_date and your own `type: "date"` fields) are placeholders or absent and at least one placeholder was seen. **`meta.revisionIsDefault: true`** when the revision is a template default (`0`, `00`, `1`, `01`, `A`, `Rev 0`) while the doc_id is a placeholder: the revision is not a real one. Both are absent, never `false`, when they do not apply. `documents()` and `search` take `filter: { meta: { blank_template: true } }` (only blank templates) or `false` (none), and the CLI `--meta blank_template=true`; the flags are in `--json` and the API (the CSV and the text listing keep their columns).
- `meta.patternMiss: ["doc_id"]` lists the fields whose value was kept although it did not match its pattern (`patternMode: "prefer"`).
- These readings are new in 0.6.1: the first `index` after the upgrade makes every stored reading again from the stored text (`meta.src.json`), without opening a file (`doctor` says `not read with the current settings` until then).

### A sidecar from a spreadsheet

A register that lives in a spreadsheet (one row per document: the path, then `doc_id`, `revision`, `effective_date`, `status` ...) becomes the library's sidecar with a short script. Save the sheet as CSV (the first column is the document's path relative to the library's folder, the other column names are metadata field names), run the script, put `library.meta.json` at the root of the library's folder and run `nexus-librarian index <id>`. The script is shipped as `scripts/csv-to-sidecar.mjs` (`node node_modules/@nexus-cortex/librarian/scripts/csv-to-sidecar.mjs sheet.csv library.meta.json`); it has no dependency and understands quotes, commas and line breaks inside a cell, a byte-order mark and CRLF; empty cells are left out, and the values go through the usual rules (a date written `03/04/2025` is `2025-03-04`).

```js
import fs from 'node:fs';
const [inFile, outFile = 'library.meta.json'] = process.argv.slice(2); if (!inFile) { console.error('usage: node csv-to-sidecar.mjs sheet.csv [library.meta.json]'); process.exit(2); }
const text = fs.readFileSync(inFile, 'utf8').replace(/^\uFEFF/, ''), rows = []; let row = [], cell = '', quoted = false;
for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
  else if (c === '"') quoted = true;
  else if (c === ',') { row.push(cell); cell = ''; }
  else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
  else cell += c;
}
if (cell || row.length) rows.push([...row, cell]);
const [head, ...body] = rows.filter((r) => r.some((x) => x.trim())), out = {};
for (const r of body) { const e = {}; head.slice(1).forEach((h, k) => { if (h.trim() && (r[k + 1] ?? '').trim()) e[h.trim()] = r[k + 1].trim(); }); if (r[0].trim()) out[r[0].trim().replace(/\\/g, '/')] = e; }
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n'); console.log(`${Object.keys(out).length} documents -> ${outFile}`);
```

**What a hit carries** (`meta`, only when a block applies and `index` / `refresh` has read the document; never for a library without a block):

```json
{ "doc_id": "QMS-1042", "title": "Gauge Calibration", "class": "SOP", "department": "Quality", "revision": "B",
  "effective_date": "2025-03-04", "issued_date": "2020-01-15", "approved": "2025-03-04 - J. Smith", "owner": "Quality Manager", "status": "effective",
  "provenance": { "doc_id": "header", "revision": "header", "status": "header" },
  "placeholders": [],
  "raw": { "effective_date": "03/04/2025", "issued_date": "01/15/2020", "status": "Effective" } }
```
`provenance` says which source gave each field (`sidecar`, `header`, `page1`); `placeholders` lists the fields that held only template text (they are absent above); `raw` has the text as written for a value reading changed (and, for a field whose text could not be read, the text with the field itself absent). A document the reader found no block in has `{ "provenance": {}, "placeholders": [] }`; a document `index` has not read yet has no `meta`.

**When it is read, and cached.** After the extraction and the index build, `index` / `refresh` / `add` read each document's header or first page, once per content: the key is the SHA-256 the extraction recorded (`mtime:size` for a text file), so a second run opens nothing and prints `unchanged`; a touched file with the same bytes is not read again; with only a SETTING changed the stored text (`meta.src.json`, next to the index) is read again, not the file; a changed sidecar re-reads that document only. `index` and `refresh` print one line when a block applies, on every run: `sops: metadata read for 6 of 7 documents (1 with placeholders, 1 without a block)` (read = documents with a header block or sidecar data; the placeholder count is a subset; a mistake in the block or in a sidecar file is listed under it). `doctor` shows the same three counts per library and says `not read with the current settings: run nexus-librarian index <id>` after a change. A search never reads a document header; it reads `meta.json`. Remove the block and the next `index` deletes `meta.json` and `meta.src.json`; hits stop carrying `meta` at once.

**Filter and register.**

```
nexus-librarian documents sops --meta status=effective --sort -revised_date                   # a table; --json for the rows; --csv for a spreadsheet (documents sops = documents --corpus sops; documents --help)
nexus-librarian search "gauge interval" --meta revision=B --meta effective_date=2025-01-01..    # only passages of documents whose metadata matches
```
`--meta key=value` (repeat it: all must match; a comma = any of; `from..to` = a range of dates, either end may be empty). The same through the API: `search(q, { filter: { meta: { revision: 'B', status: ['effective', 'in_review'], effective_date: { from: '2025-01-01' } } } })` and `documents('sops', { filter: { meta: {...} }, sort: '-effective_date' })`. A value is compared after the normalisation the stored value went through (`revision: 'b'` finds `B`; `status: 'Active'` finds `effective`; `effective_date: '03/04/2025'` finds 2025-03-04), exactly, nothing partial. **The filter is applied BEFORE the cut to `k`** (the search looks only at passages of documents that match, in both the word and the semantic legs), so a filter never leaves the result short because better-ranked documents did not match. A document with no value for a field never matches a filter on it; a library with no block cannot match any filter and is named in `note` (CLI: the same line). An unknown field name is `invalid_argument` (the message lists the fields of the libraries this caller can see); so is an empty list, a range on a text field and a date not written `YYYY-MM-DD`.

## Reading scanned pages (optional)

A scanned PDF page has no text layer, so the librarian cannot read it by itself: without this section it is counted as an unindexed page and nothing on it can be found. **With a `vision` block** the page is drawn to a picture and sent to one small vision model that returns its text, and that text is indexed and cited like any other page: `Manual.pdf, p.7 (OCR)`.

**What it is, and what it is not.**

- It is meant for ONE small OCR vision model (about 1 GB, with its projector file) on a server you run, on minimal hardware. In one field test of such a model on six handwritten pages it needed about 2.3 GB of video memory and about 0.7 to 0.8 seconds a page on a consumer graphics card, and 20 to 42 seconds a page on a CPU alone of a large server (about 45 to 65 seconds a page on 4 cores in a field report); that is a small test, not a promise. A bigger general model also works (any OpenAI-compatible chat endpoint that accepts an image), at the cost of more memory and time.
- **It is not exact.** About 5 percent of the words a small reader returns can be wrong, more on handwriting, stamps and poor scans. The package says so wherever it can: the page is cited `(OCR)`, `loc.ocr` is `true`, `loc.readBy` names the model, the extracted text marks the page `<!-- p:N ocr -->`, and a word the reader could not make out is `[?]`. A person should check the pages cited `(OCR)` before relying on a number, a part code or an amount found on them.
- **No second model decides anything.** There is one reader; a field test of small "chooser" models found no reliable gain.
- It needs `pdftoppm` (poppler-utils: `apt install poppler-utils`, `brew install poppler`) on the PATH of the process that runs `index` or `refresh`. Without it the step says `no rasteriser: install poppler-utils` and reads nothing. No native dependency is added to the package. PDF reading needs Node.js 22 or newer, as before.
- A page is read only when it has NO text at all. A page with a few characters (a scan with a stamped page number) is indexed as before.

**Off unless you switch it on, and private unless you say otherwise.** With no `vision` block, or `"enabled": false` (the default), nothing is drawn and nothing is sent. The block belongs to a library (a top-level `vision` block is the default of every library that does not say otherwise, field by field, like `pdfCopy`); `"vision": false` on a library switches it off for that library.

```
~/.cortex/corpora.json
{ "corpora": [ { "id": "scans", "paths": ["/srv/scanned-forms"], "extensions": [".pdf"],
                 "vision": { "enabled": true,
                             "endpoint": "http://127.0.0.1:8080/v1",     // a local llama.cpp server started with a small OCR vision model and its --mmproj file
                             "model": "ocr-small",                        // the name your server answers to
                             "maxPages": 40, "maxPagesPerRun": 200, "timeoutSec": 90, "dpi": 150, "concurrency": 1 } } ] }
```
A local server of this kind is started with something like `llama-server -m <model>.gguf --mmproj <projector>.gguf --port 8080 -np 1 --jinja` (llama.cpp; add `-ngl 99` to use a graphics card; `-np 1` is one slot, which is what one page at a time needs, and `--jinja` makes the server use the model's own chat template). Any server that speaks the OpenAI chat protocol with `image_url` parts works. **A specialist OCR model usually has a native instruction** (for example `OCR:`): put it in `prompt`; the default prompt is a general one. **On a CPU alone a page takes long**: a field report measured about 45 to 65 seconds a page on 4 cores with a 1B model, so set `timeoutSec` well above that (a request that gets no reply byte within `timeoutSec` is stopped; whether it counts depends on whether the reader still answers a status check, see below) and expect `index` of a big scan to take hours. Then:

```
nexus-librarian index scans --count-pages     # how many pages would be sent; nothing is sent (run `index scans` once first: on a library that is not indexed yet it only prints `scans: not indexed yet: run nexus-librarian index scans ...`, because the pages without a text layer are found when the PDFs are extracted)
nexus-librarian doctor --corpus scans         # is the endpoint answering? (asks GET <endpoint>/models; no page is sent)
nexus-librarian index scans                   # reads the pages, one request each; progress on stderr; one summary line
nexus-librarian ask "what torque does the form give for the pump bolts?"   # cited: Pump Form.pdf, p.2 (OCR)
```
| field | meaning | default |
|---|---|---|
| `enabled` | `true` switches the step on | `false` |
| `endpoint` | an OpenAI-compatible server (`.../v1`; `/chat/completions` is added, `/models` is asked by `doctor`) | required when enabled |
| `model` | the model name sent in the request | required when enabled |
| `apiKeyEnv` | the NAME of an environment variable that holds the key (never the key itself; it is sent as a bearer header and written nowhere) | none |
| `private` | `true`: the endpoint host must be this machine or a private network | `true` |
| `sensitive` | `true`: never any host that is not private (the library's own `sensitive` flag counts too) | `false` |
| `maxPages` | at most this many pages of ONE file are ever read | `40` |
| `maxPagesPerRun` | at most this many pages are sent by one `index` or `refresh`; the rest wait for the next | `200` |
| `timeoutSec` | one request is stopped after this long | `90` |
| `dpi` | the resolution a page is drawn at; the upper bound (a page is a PNG; one over 25 MB is not sent) | `150` |
| `maxPixels` | the longest side of the picture in pixels: a page larger than this at `dpi` is drawn again with `pdftoppm -scale-to` (so only that page is drawn smaller); part of the key of a stored page | `4000` |
| `imageFirst` | `true`: the message holds the picture, then the prompt; `false`: the prompt first, for a model that wants it so. **Part of the key of a stored page**: a changed order can change the answer, so the pages are read again | `true` |
| `prompt` | the instruction sent with the picture; a specialist model with a native prompt sets it here | a plain "transcribe this page exactly; mark a word you cannot read with `[?]`; reply with nothing for an empty page" |
| `concurrency` | pages sent at the same time (the first page of a run always goes alone) | `1` |

**The privacy rules** (checked every time, whether or not the block is enabled; a violation is a REFUSAL: the sentence names the host, `status` / `doctor` / `refresh` print it, `index` exits with code 3, and nothing is drawn or sent):

- `private` is `true` unless you set it to `false`: the host must be loopback (`127.0.0.0/8`, `::1`, `localhost`), a private range (`10/8`, `172.16/12`, `192.168/16`, `fc00::/7`) or a name ending in `.local` or `.internal`. A name is judged by how it is written; it is not looked up. Link-local addresses (`169.254.x.x`) are not private here.
- A library that is `sensitive` (its own `"sensitive": true`, or `vision.sensitive`) refuses every host that is not private, whatever `private` says. Nothing lifts this.
- A public host is allowed only with `"private": false`, an `https://` endpoint and a library that is not sensitive. The picture of every page then goes to that host: `doctor` and `status` say `a PUBLIC host`, and the summary line says so too.
- Redirects are never followed (a page must not be carried to another host), the key is only ever read from the variable `apiKeyEnv` names, and an error message holds neither the key nor the body of a reply.
- **Any mistake in the block** (an unknown key, a wrong type, a missing `endpoint` or `model`, a URL with a password in it) makes it invalid: the message names the key, and nothing is sent. A typo such as `"sensitve": true` therefore cannot fall back to a default.

**What a run does.** For each PDF with pages that have no text at all it: finds those pages (once per file; a count never writes), takes the first `maxPages` of them, skips the ones already read, sends at most `maxPagesPerRun` pages in all (file order, page order) and puts the text of each answered page into the file's extracted text under `<!-- p:N ocr -->`, in page order, so the passages of that page are found, cited `(OCR)` and carry the model name. The extracted text of the typed pages is not touched. A page that fails in a way that shows the reader WAS reached (the server answers an HTTP error, the answer is unusable or stops at the output limit so a half page is not used, a redirect, the reply starts and does not finish within `timeoutSec`) or that the rasteriser fails on, is recorded with a one-line reason and the run goes on; the next run tries it again, three attempts in all, then it is left alone until the file changes, the settings that are in the key change, or `index --force`. **A reader that does not answer at all is not a failed page**: a refused connection or an unknown host counts for nothing, the run stops after the first such failure with `the reader did not answer; no page was counted as an attempt`, and every page stays waiting; when nothing was accepted the summary says `got no answer`, not `sent` (since 0.7.2: `(1 request to 127.0.0.1 got no answer, 7 s)`). **A page that gets no reply byte within `timeoutSec` is told apart by one status check** (`GET <endpoint>/models`, 5 seconds): a reader that is working sends nothing until the whole page is done, so when ANY HTTP reply arrives to the check (even 401 or 404) the page counts as a try with the reason `no answer within N s while the reader is running: the page needs longer than "timeoutSec" (raise it)` and the run goes on to the next page; when nothing answers the check either, the reader is taken for dead and nothing is counted. Three failures in a row, or a refused key, stop the run (the pages not tried wait; nothing is lost). A page the reader finds nothing on (a blank page) is read once and never sent again.

**Field notes (a llama.cpp reader on a 4-core CPU; they come from field reports, this package's tests did not measure them).**

- **The reader keeps a prompt cache in memory.** `llama-server` does this by default. A page read again (after a change of prompt or dpi, for example) can be several times faster than a cold read, so timings taken on a warm server understate what a cold one needs. The server's memory grows with the pages it has read: in one report 2.4 GB after 6 pages and 2.7 GB after 12 pages, with `-np 1`. On a small machine, `--cache-ram 0` (or a low figure) keeps it flat. We have not measured that flag ourselves.
- **A page that failed only because `timeoutSec` was too low** is cured by raising `timeoutSec` and running `nexus-librarian index <library> --force`, which tries the pages that gave up again. Three slow pages in a row stop the run (the others wait for the next run).
- **A busy `llama-server` still answers the status check** within a few seconds, and it cancels the request that was abandoned, so no queue builds up behind a timeout (observed in one build of llama.cpp, not a promise of every build).
- **Exit codes of `index` and `refresh` for page reading.** A reader that did not answer is **exit 0**: the index itself succeeded and the pages wait for the next run (the summary says `got no answer`). A refused or invalid `vision` block is **exit 3**, and nothing is sent. `--count-pages` exits 3 when there is no block, or it is refused or invalid.

**The store.** `~/.cortex/librarian/<id>/pageread/` holds one small file per PDF, named by the SHA-256 of the file: the pages without a text layer and, for each page tried, the key it was read under (model, prompt, dpi), its text or its failure and its attempts (folders 0700, files 0600, each written whole and renamed into place, so a stopped run keeps every page it had). **A page already read is never sent again**; a changed file has another hash, so only ITS pages are read again; changing the model, the prompt, the dpi, `maxPixels` or `imageFirst` reads the pages again. The page pictures are never stored. Delete the folder to forget everything that was read. Turning the block off removes the read text from the index again (the stored pages stay, so turning it on again sends nothing). Libraries with no `vision` block have no `pageread` folder.

**What `status` and `doctor` say** (per library with a `vision` block; `status` asks nothing, `doctor` asks `GET <endpoint>/models`):

```
scanned pages: 41 with no text layer in 3 PDF files; 12 read from the page image, 2 failed (tried again by the next run), 4 over the page limit
page reading: on, endpoint 127.0.0.1 (this machine or a private network), model ocr-small; the endpoint is not asked here (nexus-librarian doctor)      (status)
page reading: ready, 127.0.0.1 (this machine or a private network) answered in 4 ms, model ocr-small                                                    (doctor)
page reading: NOT REACHABLE: 127.0.0.1 (...): did not answer (ECONNREFUSED); pages wait, nothing is sent until it answers (model ocr-small)             (doctor)
page reading: REFUSED: this library is sensitive: page images may only go to a server on this machine or a private network, and ocr.example.com is not one (no setting lifts this); nothing is sent
page reading: off (vision.enabled is not true); nothing is read or sent
rasteriser: pdftoppm /usr/bin/pdftoppm (pdftoppm version 24.02.0)       or       rasteriser: no rasteriser: install poppler-utils (it provides pdftoppm; ...)
a refresh would send 23 pages (at most 200 per run and 40 per file); 5 more wait for the next run: run nexus-librarian index scans
```
`nexus-librarian index scans` ends with: `scans: page reading: 41 pages without a text layer in 3 files: 23 read now, 12 already read, 2 failed, 4 over the page limit (23 sent to 127.0.0.1, 61.4 s)`, then `read by a model (ocr-small): about 5 percent of words can be wrong; check the pages cited (OCR)`. The same numbers are in `refresh()` as `pageRead`, in `status --json` and `doctor --json` as `vision`, and `list()` says `vision: { state: 'on' | 'off' | 'refused' | 'invalid', host, private, model }`. `coverage` no longer counts a page that was read as unindexed (`pages read from the page image: N`).

**Not done in this version** (see the 0.7.0 entry): a confirmation step before the first run, a blank-page test before a page is sent, pictures as documents, a second reader, a classical OCR engine, an orientation check.

## PDF copies of Word files (page citations)

A Word file has no fixed pages: Word lays it out when someone opens it. The librarian can only say "page 3" for a Word passage when the program that saved the file wrote its page marks, and many programs do not: on a typical library of Word documents only about half of the passages carry a page, on some libraries far fewer. A citation that must say where to look (`Control of Documents.docx, p.3`) needs a page for **every** passage.

**Opt-in: with no `pdfCopy` block nothing changes** (no new key, no new line, no new file in the store, no program started). With a block, `index` / `refresh` render each Word file to a PDF with LibreOffice running headless on the machine that runs the librarian, keep the PDF beside the extracted text, and give **every** passage of the Word file a page **of that PDF**. The Word file stays the document of record: it is what `file`, `rel` and `docKey` name, the copy is never indexed as a document of its own (no twin hits), and the citation says which file its page refers to.

```
~/.cortex/corpora.json
{ "pdfCopy": { "soffice": "/usr/bin/soffice", "timeoutSec": 180, "pages": "prefer", "fontconfig": "/srv/fonts/fonts.conf" },        // every library; the whole block is optional ({} or true = the defaults)
  "corpora": [ { "id": "sops", "paths": ["/srv/sops"], "extensions": [".docx", ".pdf"] },
               { "id": "forms", "paths": ["/srv/forms"], "pdfCopy": { "timeoutSec": 300 } },     // this library: its own value wins, field by field
               { "id": "notes", "paths": ["/srv/notes"], "pdfCopy": false } ] }                  // false = none for this library
```
| field | meaning | default |
|---|---|---|
| `converter` | the only value is `"libreoffice"` | `"libreoffice"` |
| `soffice` | the converter: a path (relative to the configuration file, `~/` = home) or a command name | `soffice`, then `libreoffice` on `PATH`, then the usual install places (`/usr/bin`, `/opt/libreoffice*`, `/Applications/LibreOffice.app`, `C:\Program Files\LibreOffice`) |
| `timeoutSec` | per-document time limit; a document that takes longer is stopped (the whole converter process group is killed) and recorded as failed | `180` |
| `extensions` | Word file types to render | `[".docx", ".docm", ".dotx", ".dotm"]` |
| `fontconfig` | a `fonts.conf` file (a path, relative to the configuration file; `~/` = home): set as `FONTCONFIG_FILE` for the converter and for the font check, so the fonts below are found where you installed them | the environment's own |
| `pages` | `"prefer"`: a page of the copy wins over a page the Word file itself recorded; `"fallback"`: the copy is used only for a file that recorded no pages (its passages keep the Word page and say `pageSource: "word"`) | `"prefer"` |

**The converter's environment.** It gets the process environment as it is (PATH, HOME, LANG, LC_*, TMPDIR, XDG_*, FONTCONFIG_FILE, FONTCONFIG_PATH ... all kept), with `FONTCONFIG_FILE` replaced when `fontconfig` is set. Only two kinds of variable are removed: proxy settings (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `FTP_PROXY`, `SOCKS_PROXY`, `NO_PROXY`, either case: nothing the converter does needs a network) and anything whose name contains `KEY`, `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `CREDENTIAL` or `AUTH` (so a document that makes the converter start another program never hands it your secrets). The font check (`fc-match`) runs in the same environment.

A mistake in the block (an unknown key, `timeoutSec: 0`, `pages: "sometimes"`) never throws: the default is used and `doctor` names the mistake. No LibreOffice found: the feature reports **absent** (`doctor`, `status`) and nothing else changes; install it, or name it with `soffice`, and run `index` again.

**What is stored** (`<store>/<library>/`, mode 0600, the librarian's own folder; never inside your documents):
- `pdfcopy/<path of the Word file>.pdf`: the copy; the relative path is kept and `.pdf` is added after the original extension (`pdfcopy/Quality/Control of Documents.docx.pdf`).
- `pdfcopy.json`: one entry per Word file: `sha` (SHA-256 of the file), `key` (the content key: the file, the converter and its version), `status` (`ok` or `failed`, with a one-line `reason`, and for a failed file `attempts`, `lastAttempt` and `permanent`), `pdf`, `pages`, `mapped` (passages located with confidence), `passages`, `approx`.

**When it runs.** `nexus-librarian index`, `add`, `refresh` and the API's `refresh()`, after the extraction, the changed Word files of a library go through **one converter process per chunk of at most 25 files** (LibreOffice takes seconds to start; a batch pays that once: in a field test 37 documents took 10 to 12 s in one process), the time limit of a chunk is `timeoutSec` per file summed, at most 30 minutes, and every input is checked for its PDF afterwards. If the process fails or times out, the files of that chunk are tried **one by one**, so a single bad document cannot take down the rest; a file whose PDF is missing after a batch that ended well is tried alone too (its own reason is the one recorded). Every converter process gets a profile folder of its own, so two `index` runs at once never share one. Progress on stderr. A file is rendered again only when its content, the converter's version or the format of the copy changed: **a second `index` runs the converter zero times**, a changed file once. A removed or changed Word file removes or replaces its copy; removing the block deletes the folder and `pdfcopy.json` and puts the Word pages back. A failure is recorded for THAT file (`index` goes on, the exit code is unchanged) and is **not permanent**: LibreOffice failures are often transient (a profile lock, a killed batch, out of memory), so every following `index` / `refresh` tries the failed files again (only they go back through the converter; files that are rendered cost nothing), counting `attempts` and `lastAttempt` in `pdfcopy.json`. After 3 failed attempts the entry stays `failed` with its reason and is left alone until the file changes or you run `index --force` (which renders every file again and starts the count from none); `doctor` and the `index` summary say `F failed (N gave up after 3 attempts)`. A Word file that is certainly unreadable (not a zip package, no document part: found before the converter is started) is recorded once and never retried. A search never converts anything.

**What a hit looks like.**
```
"loc":  { "page": 3, "pageSource": "pdf-copy", "src": "/srv/sops/Control of Documents.docx" }        // pageEnd when the passage runs onto the next page; pageApprox: true when the page is a guess; kind: "header" for the file's own header / footer text (page 1, exact)
"cite": "Control of Documents.docx, p.3 (PDF copy)"
"open": { "path": "<store>/sops/pdfcopy/Control of Documents.docx.pdf", "page": 3, "kind": "pdf-copy",
          "hint": "Open the PDF copy at page 3", "original": "/srv/sops/Control of Documents.docx" }
```
| cite | meaning |
|---|---|
| `Control of Documents.docx, p.3 (PDF copy)` | the passage is on page 3 of the PDF copy |
| `Control of Documents.docx, p.3-4 (PDF copy)` | it runs across a page break |
| `Control of Documents.docx, p.3 approx. (PDF copy)` | too few of its words were found in the copy (or none: the page of its nearest neighbour is given); the page is a guess (`loc.pageApprox: true`) |
| `Work Instruction 14.docx › 4 Calibration (p.5 approx.)` | no copy (no block, no converter, or this file failed): the page the Word file itself recorded, as before |

`Librarian.open(hit)` returns the same `open` plus `headingPath`. The path of the copy is derived from the file and the library, never read from the hit; and the allow-list's containment check accepts the library's **own** `pdfcopy/` folder for hits of that library, and still refuses everything else (another library's copy, the rest of the store): `invalid_argument`. A `Librarian` limited by `allowedCorpora` never sees another library's copies, counts, file names or converter lines, in any call.

**How a passage gets its page.** The copy's text is read page by page with the package's PDF reader. Both texts are normalised (case, whitespace, ligatures, typographic quotes and dashes, bullets; hyphenation at a line end is joined; a header and a footer that repeat on most pages are left out), cut into words and aligned like a patience diff: word groups that occur exactly once on both sides anchor a monotone skeleton, the stretches between anchors are aligned again, and a stretch with no anchor (the same paragraph repeated) is matched in order. Because the alignment is monotone, repeated phrases resolve in reading order and table cells that the converter prints in another order only lower the share of matched words. A passage takes the page of its first and last matched word. Two kinds are not read that way (0.6.2): the file's header / footer note is page 1 of the copy and exact (`loc.kind: "header"`, never approximate), and a passage with a table is aligned cell by cell, each non-empty cell looked up between what the passages before and after it matched, so the page is that of the first row with a cell that can place the table and `pageEnd` that of the last such row, however the converter ordered the cells of a row (from 0.6.6 only cells of 3 words or more, long words or identifiers that stand on one page of the copy place a table, and a doubtful first or last row makes the page approximate: see the 0.6.6 entry; from 0.6.7 a table that would be approximate is looked up once more inside the stretch between its neighbours: see the 0.6.7 entry). On the package's synthetic test documents (a header, a footer, hyphenated line ends, repeated phrases, tables) every passage lands on the right page; `index` prints how many passages were located and how many have an approximate page.

**Fonts: why a page number can differ from Word's.** LibreOffice lays a document out with the fonts the SERVER has. A document set in Calibri that is rendered on a server with only DejaVu breaks its lines and pages elsewhere. In a field test of 37 documents that also existed as PDFs exported by Word, with only DejaVu installed the page count matched Word's own PDF for 19 of the 37 documents and the page text for 11 % of the pages; after the metric-compatible fonts were installed, 37 of 37 page counts and 211 of 211 pages were equal to Word's. So a `(PDF copy)` page equals the page Word shows **only when the server has these fonts** (same letter widths): Liberation Sans for Arial / Helvetica, Liberation Serif for Times New Roman, Liberation Mono for Courier New, Carlito for Calibri, Caladea for Cambria.

The librarian checks it for you. When a Word file is rendered, the font names it is SET IN are read and stored: the fonts of the runs of its body that have text, through the styles those runs use (the character style, the paragraph style or the default one, the table style, each over the style it is based on), the document defaults and the theme's Latin font when a run uses a theme font. **A font that is only listed is not counted:** the East Asian defaults Word writes into every font table and theme (MS Gothic, MS Mincho), styles nobody uses and font-table entries nothing references stay out of the report; an East Asian or complex-script font counts only for a run that holds characters of that script (CJK, kana or Hangul; Arabic, Hebrew, the Indic scripts, Thai ...), so a Japanese run set in MS Gothic is listed and an English run with `eastAsia="MS Gothic"` is not. Each name is resolved with `fc-match` run in the converter's environment and compared with the table above (a font whose own family is installed counts as resolved; Symbol and Wingdings are ignored). `index` / `refresh` and `doctor` then say, when some have no metric-compatible face:
```
pdf copies: fonts: 2 named fonts have no metric-compatible face here (Calibri x31, Cambria x4): page numbers may differ from Word; install Carlito for Calibri, Caladea for Cambria
pdf copies: fonts: Tahoma x43, Segoe UI x3: no free metric-compatible face exists: page numbers for these documents may differ from Word whatever fonts the server has
pdf copies: fonts: Aptos x2: not available here, and whether a free metric-compatible face exists is not known: page numbers may differ from Word
```
**The groups** (a line each, only the ones that apply): fonts whose free face is already installed but that fontconfig does not map to it (`Cambria Math` with Caladea installed: nothing more to install; add an alias to your `fonts.conf`: `<alias binding="same"><family>Cambria Math</family><prefer><family>Caladea</family></prefer></alias>`); fonts with a known free face of the same letter widths, which the server can install (Calibri and Calibri Light: Carlito; Cambria and Cambria Math: Caladea; Arial: Liberation Sans; Arial Narrow: Liberation Sans Narrow; Times New Roman: Liberation Serif; Courier New: Liberation Mono; only these get an "install" hint); fonts for which **no free metric-compatible face exists** (Tahoma, Segoe UI and its weights, Segoe UI Symbol: Verdana and DejaVu Sans are wider than Tahoma; nothing the server installs fixes the page numbers of those documents); and every other font that is not available here (Aptos, Open Sans, MS Gothic ...), for which the report makes **no claim** either way. A font that is installed under its own name is never listed. (`--json`: `pdfCopy.fonts` = `{ state, checked, unresolved: [{ name, documents, resolvedTo }], installable: [{ name, documents, resolvedTo, equivalent }], noFreeEquivalent: [...], notKnown: [...] }`; `unresolved` is all of them and the three lists split it, present when `state` is `unresolved`); without `fc-match` on the machine: `pdf copies: font check not possible (fc-match not found)`. What a document's fonts resolve to is part of its copy's key: **after you install the fonts, the next `index` renders the affected documents again.** (0.6.1 reads the names again for a library indexed before: a copy that was rendered with the fonts it has now is kept, not rendered again.)

The recipe (nothing else is needed):
- Install the fonts. Debian / Ubuntu: `apt install fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea`. With Nix: the nixpkgs packages `liberation_ttf`, `carlito` and `caladea`.
- Where the system's fontconfig does not know them (Nix, a container without root), write a `fonts.conf` that includes the system one, adds one `<dir>` per font folder and names a writable `<cachedir>`, and point the converter at it with `pdfCopy.fontconfig` (or `FONTCONFIG_FILE=/path/to/fonts.conf`):
```
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>/path/to/liberation-fonts/share/fonts/truetype</dir>
  <dir>/path/to/carlito/share/fonts/truetype</dir>
  <dir>/path/to/caladea/share/fonts/truetype</dir>
  <cachedir>/path/to/a/writable/folder/fontconfig-cache</cachedir>
</fontconfig>
```
- Check: `fc-match Calibri` should print Carlito; the check script below prints `fontCheck: PASS` when the PDF embeds the right faces.

**doctor and status** print, per library with a block: `pdf copies: N of M Word files rendered (F failed, X absent converter)`, and `doctor` also runs `soffice --version` (5 s limit) and prints `soffice: <path> (<version>)` or `soffice not found: pdf copies are off for this library`. The `level:` line is not affected. `--json` carries the same as `pdfCopy` on each library; `documents()` rows carry `pdfCopy: { status, path, pages }`.

**Honest limits.**
- The page numbers are the pages of **LibreOffice's rendering**, which can differ from the pages Word itself shows (fonts, line breaking, compatibility settings). That is why the citation says `(PDF copy)` and `open` points at the copy, not at the Word file. A server missing the fonts a document uses will paginate it differently from the author's machine (see "Fonts" above: the report names them, and the recipe fixes it).
- Macros are never run (a headless conversion does not run document macros) and a macro project is never parsed. A password-protected or corrupt document fails (recorded, not retried). Fields that Word computes when it opens a file (a table of contents, page numbers, dates) are LibreOffice's.
- The converter runs on the server's CPU: expect seconds per batch for short documents (the first start after a boot is the slowest; a very long document takes more), so the first `index` of a large library takes a while and later runs cost nothing for unchanged files. Measure with the check script below.
- Reading the copy needs Node.js 22 or newer (the package's PDF reader needs it; Word, Excel and text files are read on Node.js 20). On an older runtime nothing is converted and `index` says so.
- The package makes no network call. The converter is started with a fresh profile folder per document, no shell, and its own process group, which is killed as a whole when the time limit passes.
- A passage whose own words are not in the copy (a header or footer note, a text box LibreOffice moved) gets its neighbour's page and is marked approximate.
- Disk: one PDF per Word file in the store, in addition to the extracted text.

**Check a server before you rely on it.** On the machine that will run `index`:
```
node node_modules/@nexus-cortex/librarian/scripts/check-soffice.mjs [--soffice /path/to/soffice] [--fontconfig /path/to/fonts.conf] [--timeout 120]
```
It builds a 3-page test document and a font test document (it names Calibri, Arial and Times New Roman) in a temporary folder, renders both with the real converter in ONE process exactly as `index` does, reads the PDFs, maps the 12 paragraphs and looks at the font names the second PDF embeds. It prints the converter's version, the batch time, the counts and `PASS`, or `FAIL: <reason>` with exit code 1 (2 = wrong arguments); and a `fontCheck:` line: `fontCheck: PASS` (the embedded faces are Carlito and Liberation, or the fonts themselves), or `fontCheck: WARN: asked for Calibri, the PDF embeds DejaVuSans: page numbers will differ from Word: install the fonts (README recipe)` (exit code 0: it works, the page numbers just will not equal Word's). It writes nothing outside its own temporary folder.

## Two processes, one library (the index lock)

Indexing writes several files in a library's store folder (`index.json`, the extraction cache, `meta.json`, `pdfcopy.json`, the PDF copies, `vectors.*`). Two processes that do it to the SAME library at once, a scheduled `index` and a person's `refresh`, or two `refresh()` calls of a server, used to race on them. Now there is **one advisory lock per library**, `<store>/<library>/.lock`, taken by `nexus-librarian index`, `refresh` and `add` (and by `refresh()`, `corpus_refresh` and `corpus_add`); two libraries are indexed side by side.

- The lock is a file created in one step (it cannot be created twice) that holds the process id and the time it started; its modification time is a heartbeat that the holder renews every 10 seconds.
- A **second indexer waits** (up to `LIBRARIAN_LOCK_WAIT_SEC` seconds, default `120`; a fraction is fine; `0` = do not wait) and then finds everything already done: nothing is extracted, read or rendered twice. It says so on stderr when the wait begins.
- A lock is **stale**, and taken over at once, when its process is gone or its heartbeat is older than 120 seconds, so a killed indexer never blocks a library.
- If the lock is still held when the wait ends, the second indexer changes nothing and fails with `library "sops" is being indexed by pid 4242 (started 2026-01-02T03:04:05.000Z)`: exit code **3** on the command line, a `failed` `LibrarianError` from `refresh()`, an error result from the MCP tool, `FAILED —` and that text for a library of `refresh` without an id.
- The lock is released when the work ends, on an error, on SIGINT and SIGTERM (the signal is then passed on) and at exit.
- **Reading never takes the lock:** `search`, `ask`, `documents`, `doctor`, `status` and `list` work while a library is being indexed, from the files of the last complete index (every file is written whole and renamed into place).
- If the lock file cannot be made (a read-only store) the work runs without it. The lower-level functions (`extractCorpus`, `metaCorpus`, `pdfCopyCorpus`, `embedIndex`) take no lock; `withLibraryLock(store, id, fn)` is exported for code that calls them.
- `LIBRARIAN_LOCK_WAIT_SEC` is a package-level environment variable (not a harness lever), like `LIBRARIAN_NO_WORKER`.

## Programmatic API (contract v1)

For a program that embeds the librarian in its own process (a search server per department, an agent tool, a back-office script) and wants JSON shapes it can rely on, with TypeScript types:

```
npm install @nexus-cortex/librarian zod @modelcontextprotocol/sdk      # the two peers are only needed for the MCP server, npm installs them anyway; add @types/node for the types
```
```ts
import { createLibrarian, LibrarianError } from '@nexus-cortex/librarian';

// one process per department: this one can see the "sales" library, and nothing else exists for it
const librarian = createLibrarian({ allowedCorpora: ['sales'], configFile: '/srv/search/libraries.json' });

export async function ask(question: string) {
  try {
    const { hits } = await librarian.search(question, { k: 6, dedupe: 'stem' });
    return hits.map((h) => ({ cite: h.cite ?? `${h.rel}:${h.start}-${h.end}`, heading: h.heading, text: h.text, open: librarian.open(h).hint }));
  } catch (e) {
    if (e instanceof LibrarianError && e.code === 'invalid_argument') return [];   // an empty or over-long question
    throw e;
  }
}
```
`createLibrarian(opts?)` returns a `Librarian` with six methods, all returning plain data (or throwing a `LibrarianError`). It uses the same search as the CLI and the MCP tools (including the neural embedding leg when an `embedding` block is configured), so it finds what they find.

| call | returns |
|---|---|
| `list()` | `LibraryInfo[]`: `id`, `title`, `paths`, `root?`, `builtin?`, `inScope`, `everywhere`, `files`, `chunks` (null until indexed), `lastIndexed`, `level` (1 or 2), `levelNote`, `sensitive?`, `metadata?` (`sources`, `fields`, `problems?`: only when a metadata block applies) |
| `search(query, opts?)` | `SearchResult`: `query`, `hits`, `searched` (ids), `notSearched` (ids), `note?`, `notExtracted?`, `better?` |
| `answer(query, opts?)` | `AnswerResult`: `query`, `answer` (`text`, `mode` `extractive`/`model`, `sources`, `note?`), `sources`, `hits`, `searched`, `notSearched`, `notExtracted?`, `better?`, `note?` (the JSON of `ask --json`) |
| `open(hit)` | `OpenTarget`: `path`, `page?`, `sheet?`, `range?`, `headingPath?`, `hint`. Pure: reads no document |
| `refresh(id)` | A library another process is indexing is waited for, then a `failed` error (see "Two processes, one library"). `RefreshResult`: `id`, `files`, `extracted`, `unchanged`, `chunks`, `unreadable`, `ms`, `metadata?` (`documents`, `read`, `withPlaceholders`, `withoutBlock`, `unchanged`, `opened`, `problems?`: only when a metadata block applies), `pdfCopy?` (`words`, `rendered`, `converted`, `unchanged`, `failed`, `absent`, `pending`, `mapped`, `passages`, `approx`, `converter`: only when a `pdfCopy` block applies). Extracts new and changed Word / Excel / PDF / CSV files and re-indexes; returns when done (no change events) |
| `doctor(id?)` | the JSON of `nexus-librarian doctor --json` for the libraries this instance can see |
| `documents(id?, opts?)` | `DocumentInfo[]`: one row per original document of a library (`corpus`, `file`, `rel`, `docKey`, `size`, `mtime`, `extraction?`, `meta?`, `pdfCopy?`: `{ status, path?, pages?, reason? }` of a Word file's PDF copy). `opts`: `filter: { meta }`, `sort` (a field, `'-field'` for descending, or `{ by, dir }`), `all`. Reads the stored index and metadata, opens no document; limited by the allow-list like every other call. See "Document metadata" |

A **hit** (`LibrarianHit`) is what `search --json` prints, plus `docKey`: `n` (rank), `corpus` (library id), `file` (absolute path of the original), `rel` (path relative to the library folder), `heading`, `start`, `end` (lines), `text`, `score`, `docKey` (the original file's path relative to the library folder, never the extracted-text copy: two hits with the same `corpus` and `docKey` are from one document), `via` (`bm25` and / or `semantic`), `cover`, and, for a Word / Excel / PDF / CSV passage, `loc` (`page`, `pageEnd` when it runs across a page break, `pageSource` / `pageApprox` / `kind` for a page of a PDF copy, `headingPath`, `sheet`, `range`, `src`) and `open` (`kind` / `original` for a PDF copy); **`cite` is always present** (0.6.0): for a text passage `Notes.md › Section heading`, or `Notes.md, lines 12-20` when it has no heading; for a Word passage with a PDF copy `Control of Documents.docx, p.3 (PDF copy)` (see "PDF copies of Word files"); `alsoIn` only after `dedupe: 'stem'`; `meta` only when a `metadata` block applies to the library (see "Document metadata").

Options of `search` and `answer`: `k` (1 to 20, default 6), `corpus` (one library id), `filter: { corpora: [...] }` (several; `[]` searches nothing) and `filter: { meta: {...} }` (document metadata, see above; `blank_template: true | false` is accepted), `lexical` (words only), `all` (without an allow-list: every registered library whatever the directory), `dedupe`, `perDocument`. **`dedupe`** (default `'none'`: the ranked passages as they are): `'document'` keeps the best passage of each original file; `'stem'` keeps the best passage of each file-name stem within a library, so `Manual.docx` and `Manual.pdf` count once and the hit says which siblings were folded (`alsoIn: ['Manual.pdf']`). It is applied after ranking and before the cut to `k`, over a wider candidate list (up to three times `k`, at most 60 per library; the retrieval itself offers about 20 per library, so a very large `k` cannot dig deeper). **`perDocument`** (a whole number, 1 to 20; 0.6.1): how many passages of ONE document to keep. With `dedupe` set the default is 1 (the best passage of each document, as before); without `dedupe` and without `perDocument` nothing is limited. `perDocument: 3` keeps up to the three best passages of each original file, still in score order across documents; with `dedupe: 'stem'` `Manual.docx` and `Manual.pdf` are ONE document: the copy of the best passage is the one whose passages (up to `perDocument`) are kept, the twin is folded away and named in `alsoIn` of each kept hit, and every hit has `docKey` (two hits with the same `corpus` and `docKey` are from one document). `k` counts passages and is applied after this step; the candidate list is widened to `perDocument` times the usual (still at most 60 per library; the retrieval offers about 20 per library, so a small `k` with a large `perDocument` can return fewer passages than asked). On the command line: `search "..." --per-document 2 --dedupe stem` (`--dedupe none|document|stem`; with `--json` each hit then has `docKey`).

Options of `createLibrarian`: `allowedCorpora`, `config` (a configuration object), `configFile` (a path), `isolated`, `sgrepPath`, `env`, `cwd`.

- **Which configuration.** With neither `config` nor `configFile` it reads the usual files (`~/.cortex/corpora.json`, `<cwd>/.cortex/corpora.json`, `$LIBRARIAN_CONFIG`) merged, plus the built-in `cortex-docs`, exactly as the CLI does, again on every call. With `config` or `configFile` the given configuration is **isolated** (`isolated` defaults to true): the global registry, a project file, `$LIBRARIAN_CONFIG` and the built-in docs are NOT merged in (the built-in docs are there only if your configuration lists them), `doctor().configRead` lists only your file (none for an object, and none with an allow-list), and a library registered elsewhere cannot appear. `isolated: false` gives the merged view with yours laid on top (yours wins by id). `configFile` is read again on every call (a library added to it later is picked up) and a file that cannot be read is a `failed` error. Index files go to the configuration's `storeDir` (default `~/.cortex/librarian` under `env`'s home): set `storeDir` for a self-contained serving directory.
- **The sgrep binary** (`sgrepPath` option, or `"semantic": { "sgrepPath": "..." }` at the top level or inside a library; a relative path in a file is taken from that file's folder, `~/` is the home directory). Order, the first that exists and is executable wins: the option, the library's own key, the top-level key, `$SGREP`, `~/.cortex/bin/sgrep`, `~/.local/bin/sgrep`, `/usr/local/bin/sgrep`. When a path was named, `doctor` and `status` say which binary answered and whether the path named was usable (`sgrep.source`, `sgrep.configured`; a library with its own path has `sgrep` in its block), and the `level:` line follows the binary that is really there: a named path that does not exist falls through to the next one and says so, and `word matching only: sgrep absent` when nothing is found. With no path named nothing changes in any output.

**Semver promise.** Within the 0.x minor releases the v1 shapes only gain optional fields: no key is removed, renamed or given another type, no error code changes meaning. A breaking change raises `CONTRACT_VERSION` (exported, currently `1`) and is announced in this README and the release notes. `tests/contract/contract.v1.test.ts` holds golden JSON of every shape and fails when a key disappears or changes type. The TypeScript types ship with the package (`dist/types`, wired through `types` and the `exports` map for `.` and `./extract`); `npm run verify:types` packs the package and compiles a scratch consumer against the tarball under `strict`.

**Errors.** Every failure is a `LibrarianError` with a `code` and a stable message; `JSON.stringify(error)` gives `{ code, message }`.

| code | meaning |
|---|---|
| `unknown_corpus` | the library named does not exist FOR THIS CALLER (`No library "x". Known: a, b.`, listing only the libraries the caller can see). A library outside the allow-list gets exactly this error, the same one as an id that was never registered |
| `invalid_argument` | a missing, mistyped or out-of-range argument (an empty question, `k: 0`, a bad `dedupe`, an allow-list that is not an array of strings, a hit that does not belong to the library it names); apart from a `filter.meta` field name, which is checked against the libraries the caller can see, it never depends on which libraries exist |
| `read_only` | the call would change the index and `LIBRARIAN_READONLY=1` is set |
| `failed` | the operation failed (a library folder that is gone, an unreadable configuration file, an index that cannot be written); the message says why |

**The allow-list.** `allowedCorpora: ['sales']` limits an instance to the libraries with exactly those ids (no patterns, no prefixes, no case folding). Every other library DOES NOT EXIST for it: it cannot be named, listed, searched, answered from, refreshed, opened or detected. Naming one (`corpus: 'engineering'`, `filter`, `refresh`, `doctor`, a hit passed to `open`) returns the same `unknown_corpus` error as an id that was never registered; `list`, `search` (`searched`, `notSearched`, `note`), `answer`, `doctor` and `status` never contain its id, title, folder, file names, passage text or counts. With a list, the default search covers every library on it whatever the working directory (`all`, `everywhere` and `cwd` cannot widen it). An empty array allows NOTHING (never "everything"); an entry that names no registered library is accepted and matches nothing else (the process may start before its library exists, and the library is picked up once it appears); a list that is not an array of strings is refused. The instance keeps its own frozen copy of the list, so two instances with different lists in one process cannot see each other's libraries. `open(hit)` refuses a hit of a library outside the list and a hit whose file does not lie inside the library it names (so a made-up hit cannot make another library's path "openable"). The same list on the MCP server, `createLibrarianMCP(undefined, { allowedCorpora: ['sales'] })`, limits `corpus_list`, `corpus_search` and `corpus_answer` (their schemas are unchanged) and `corpus_refresh` (only these libraries); `corpus_add`, `corpus_remove` and `corpus_scope` are not offered, because they create or change registry entries, and an id or path check would reveal a library outside the list. The lower-level functions take the same list as an option (`loadConfig(env, cwd, builtinDir, allowedCorpora)`, `libraryStatus`, `doctorReport`, `refreshCorpus`, `restrictConfig`).

How it works: one function, `restrictConfig`, removes the other libraries from the configuration before any other code sees it; every path for a limited caller (the API, the MCP server and its search worker thread, status, doctor, refresh) goes through it, so there is no per-operation check to forget and nothing for a message to leak. **Limits.** This is isolation between the callers of one process through this package's API, not an operating-system sandbox: the process can still read every file its user can read, and the index store of another library stays on disk (it is never opened by a limited caller). The configuration files are trusted: whoever can write `corpora.json` can redefine a library under an id on the list. The lower-level exports (`openLibrary` with an unrestricted configuration, `semanticHealth()`, `neuralHealth()`, `sgrepSearch`) are process-wide and not scoped: do not hand them to code that must stay inside its list. sgrep keeps its own on-disk cache under the store, which a limited caller never queries for a folder outside its libraries.

Retrieval = BM25 (pure TypeScript) fused with the harness's `sgrep` semantic search when installed, with floors so an unrelated question returns nothing instead of a stray hit.
Answers cite the passages they came from (`[n]` → file › heading : lines). Status: 0.6.7.

License: AGPL-3.0-only OR a Spitfire commercial licence (see LICENSE, LICENSE-COMMERCIAL.md) — the same terms as `@nexus-cortex/browser` and `@nexus-cortex/desktop`.
