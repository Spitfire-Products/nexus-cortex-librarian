# Changelog

Releases before 0.12.1 are described in the README, one section per version.

## 0.15.1

**`exclude`: leave named documents out of one call.** `search()` and `answer()` take `exclude: [...]` (command line: `search` / `ask` with `--exclude <path>`, repeatable, or `--exclude-from <file>`, both in `--help`; HTTP: `exclude` on `/v1/search` and `/v1/answer`, an array in a `POST` body or a repeated `GET` parameter; MCP: an `exclude` array on `corpus_search` and `corpus_answer`), for example for revisions your own records know to be superseded.

- A document is named by its path as the results give it (`rel`), or `<library id>:<path>`. A path without an id names that path in every library searched. At most 500 names.
- The call behaves as if those files were not in the library: they are left out before ranking, so they are not retrieved, cited, listed in `alsoIn` / `copies` or sent to an answer model or reranker, and they use up none of `k` or `perDocument`. A file left out is not counted as waiting for extraction (one with no passage yet is not left out: see the next point), and the entity graph of the result does not draw from their passages. A twin (`X.pdf` beside `X.docx`) is left out only when it is named too.
- A name matches a file only when the reader of the call is shown at least one passage of it. Every other name (no such file, a file withheld from the reader, a file with no passage: scanned, unreadable, empty, a document file not yet indexed or changed since it was) is listed once in `excludedUnknown`, all alike; it is not an error.
- `--exclude-from` trims each line and skips empty lines and lines starting with `#`.
- Without `exclude`, or with an empty list, results are as before. The input schemas of `corpus_search` and `corpus_answer` gain the one optional property: a host that pins them must take the new schemas.
- **Known:** `entity` and `related` do not take `exclude` (the HTTP entity route refuses a request that carries it). A name or alias the entity graph learned only from a left-out file can remain on an entity that other files mention.

## 0.15.0

For a program that shows documents on its own pages. All of it is off unless asked for; README: "Pages of your own".

- **Items.** `redactText(..., { reader: { point: 'terminal' }, items: true })` also returns one item per masked place: `id`, `line`, `start`, `end`, `class`, `kind`, `rule`, `approvable`, `opener?`. The id is made from the masked text, the places and the rules, never from a hidden value.
- **`publish: true`** gives the printed form (the `published` row; short codes and personal details masked). It is never looser than what a person is shown.
- **`listRedactionRules(policy?)`** lists 20 built-in rules, the site rules and the declared labels, with an invented example each (none for a site rule of literal `values`: the listing never prints a value it hides). **`testRedactionRule(rule, text)`** is a dry run.
- **The policy** takes `site_rules` (label words, literal values or a character template; no regular expression; they only add masks, for every reader) and `disabled_defaults` (for a person and for printed text only). A rule that finds sure passwords or keys cannot be switched off (`canDisable` in the listing): a policy that names one is not valid. A policy that cannot be used gives the built-in rules.
- **`policy.approved`** prints one item in the clear when two different non-empty names approved it, and reports what was printed and what was not applied. Short codes, listed values, personal and sensitive places and a site rule's masks can be approved (`item.approvable`); a sure secret (a key, a private key, a password after its label or in its column) never can, and is reported as `not_approvable`.
- **Known:** an id names a place, not a value (keep approvals with the document revision); a site rule reads one line (no value on the next line or in the next cell, no running text); in the printed form the page numbers of a table of contents are masked; a password written after its label (`secret.labelled`) can neither be approved nor switched off in this version; switching off `secret.code` or `secret.listed` needs one person's entry, not two; a listed value that can be approved may be a password the rules are not sure of; items are of the text given (for a table or list broken across parts the ids are those of the part). The limits listed under 0.14.4 and in the README's Known parts still hold.

## 0.14.4

- **One document, one hit.** A search result list (API, HTTP, `search` on the command line) shows a text file and its PDF copy once, with `copies` on the hit, when both have the same document number and revision and the same text apart from layout (the README lists what is set aside; the column of a figure in a space-aligned `.txt` is not compared). `allCopies: true` / `--all-copies` (now in `--help`) gives the list as before. `ask` / `answer`, embeddings and the MCP tool are unchanged.
- **The `_` spellings of the opener words open a list** (`password_list`, `Login_data`, `admin_credentials`), on a line and in a sheet cell. Only adds to what 0.14.3 masks. More false masks to expect where a table or setting name of that kind stands on its own line over entries.
- **Faster:** a long run of spaces inside a line under an opener (several seconds at 100,000 spaces before), and a sheet of 1,000 password columns by 100 rows (about 10 s before).
- **Not changed:** a PDF's extracted text. A title that wraps onto a second line in large type is read as two headings, and a file name wrapped at a hyphen keeps a space there, so such passages from a PDF still look cut.
- **Known:** several fields written on ONE line after a full stop are read as 0.14.3 read them (for example the line `Owner: Saw Cell Lead. Revision A.` gives the whole text after the colon as the owner); an attempt to end a value at its sentence was withdrawn before release because it cut names that hold an abbreviation or the word Rev. A text file and its PDF copy are folded only in a library with a `metadata` block; a multi-page PDF whose repeated header or footer the extractor set apart is never folded; the MCP search tool lists both files.

## 0.14.3

- **More is masked, nothing less than 0.14.2.** A list under a line that ends in one of a closed set of password words (the table in the README: `Passwords`, `HMI password list`, `Logins` ...) with no colon, or under a sentence such as `The panel passwords are`. It opens with at least two entries of one form; once open, every line down to a blank line, a heading, another label or the end of the table is masked. Every version before this showed such lists to a model and an agent.
- **A column under a password cell** in a spreadsheet, CSV or Word table is masked, wherever the cell stands. A one-column sheet's values went to the embedding endpoint in clear before.
- **`index --force`** rebuilds vectors that were made from text which is masked only now; a plain refresh keeps them. What was sent to a service was sent.
- **A `sentence` (a lead-in a person may clear) holds a finite verb**; `... passwords as follows` is a `label`, also behind an abbreviation.
- A clearance also leaves the line after `(1)`, a picture line, a note in brackets without digits, "here they are" and "these are".
- **False masks** to expect: every line inside an opened list; in a table, the names under a row called `Password` (key/value and comparison tables). See the README.
- **Not covered:** a PDF whose text is extracted with its lines joined gets none of the line forms (as in every version); a label with a colon and tables are read as before.
- **Known, unchanged:** a checksum or a git hash directly after `token`, `secret` or `access key` is masked; a table row followed by 100,000 spaces is very slow (also in 0.14.2).
- Known (found by the second pre-publish pass): a form written with `_` (`password_list`) opens nothing; a line under an opener with tens of thousands of spaces between two words is slow; a sheet with hundreds of password columns costs more; in a list of one word a line a second line of two characters or a time keeps it from opening; mixed-case field names one a line under an opener are masked.

## 0.14.2

- **Fixed (also in 0.14.0 and 0.14.1): a passage could mask less than its whole file.** Where a long list was cut into a second passage, a label line with no colon (`Password is`, `The admin password is`, a sentence that ends "the password is"), a blank line, then the list: the values of the second passage went in clear to the embedding endpoint, an agent search and the other routes. Now the whole file is read for every passage, on every route, and what that reading masks in a passage is masked there. **No refresh is needed** for what is returned or sent from now on: the file (or the stored passages, when the file is gone) is read again when a passage is used, so an index built by 0.14.1 is covered as it is. What 0.14.1 already sent to an embedding service was sent; `nexus-librarian index --force` makes new vectors from masked text (a plain `refresh` keeps the old vectors).
- **A sentence that ends "... the password is" is read as in 0.14.1:** it opens a list. To handle a manual where that is wrong, `redactText` now reports the lead-ins (`redaction.openers`) and takes a named person's clearance of a sentence (`policy.cleared`); see the README. A clearance belongs to one text (it is void when the text changes by a single character), never lifts the line directly after the sentence (blank and filler lines passed over), and is recorded with `applied` and, if nothing was done, why. A line that is only a label is a `label` and cannot be cleared. Known limit: a bold label line that holds an abbreviation written with a full stop (`no.`, `bldg.`, `rev.`, `approx.`) is still classed `sentence`, so a named person could clear it; the line directly under it stays masked either way. No route of the librarian takes a clearance.
- **Fixed: a table of contents no longer hides its page numbers from a person** at the command line, when it is proven by structure (see the README). For every other reader the mask stays; it is counted as `contents_page`. Known limit: a list of codes written exactly like a contents page is shown to a person.
- **More is masked:** a bare token of 32 or more letters and digits directly after `token`, `bearer`, `secret`, `apikey`, `api key`, `access key`, `secret key`, `private key` or `license key`, for every reader. The bare word `key` is not one of them.
- **`redactText`: new `context.before`** (the lines above a cut passage, read for scope only). A policy that cannot be used is named in `redaction.sentence` and `redaction.problem`; a `reader.point` that is none of the three throws.

## 0.14.1

- **Fixed: a blank line ends the sure scope of a lead-in's list.** In 0.14.0 an ordinary line one blank line below the entries under `Passwords:` (`Contact: <mail>, phone <number>`) was masked as a password, also for a person. It is now in the label's reach: a person reads it (personal details are treated as anywhere else). For a model, an agent and a key holder over HTTP nothing that 0.14.0 masked is shown, whatever the policy's `roles` grant: 0.14.0's reading is run beside this one on every text and what it covered stays masked (`[SECRET:listed]`, personal details keep their kinds); the value of every `name: value` line of the first paragraph after the list is masked for them too. A single strong value that 0.14.0 masked under a label stays masked for a person too. A `## Passwords` heading is unchanged: its section stays covered across blank lines. A blank line still does not end a list when the items of a bulleted or numbered list stand apart, when, after a list of plain lines, what follows is a further list (it begins with a name and a value, and is two or more one-value entries or holds a strong secret after a name), or when blank lines also part the entries from each other (the paragraphs of a Word file).
- **The reach is labelled as what it is:** `[SECRET:listed]`, counted apart in the notice, by the line. A listed value that is only personal details keeps its `[PERSONAL:...]` kinds wherever those details are masked (a model listed in `localModels` still gets `[SECRET:listed]`).
- **New: `redactText(text, { reader, context?, policy? })`** returns `{ text, redaction? }`: the librarian's rules on a text your program renders itself.
- **`Logins`, `Log-ins`, `Login details / data / list / table / sheet`**, with words that say whose before them (`HMI logins`, `Admin logins`), are a password label. `Login` alone, `Login <other word>`, `Failed logins` and `Remote logins` are not. Changes behaviour: lines under such a heading are now masked.
- **The masking step runs two readings** (this one and 0.14.0's), so it takes longer; a copy of 0.14.0's rules is part of the package.
- `CHANGELOG.md` is part of the package. The rule set's name is still `nexus.redact.rules/1` (a policy file needs no change).

Known:

- Under a passwords label, a value BEFORE the line's first separator, and a line with an unlisted separator or none, are still shown when the value is weak.
- A bare title line `Passwords` with no colon and no `#` is no label.
- `redactText` cannot take the context the librarian carries above a passage it cuts: a caller that cuts a text itself should pass the label line in `context.heading`.
- After a bulleted list, a following paragraph of plain `name: value` lines is readable to a person.
- Beyond the lines that 0.14.0 treated as part of a list (and the first paragraph after it) the reach is by shape: a plain-word password is not found there.
- A line that follows a further list in the same paragraph (one that holds a strong value, a material grade such as `S355J2+N` among them) is masked with it, also for a person.
- In a Word file whose entries are separate paragraphs, a line after the list can still be masked with it.
- CPU time against 0.13.4: not measured for this release.

## 0.14.0

**Secrets and personal details are masked before they leave (the redaction rules are built in as a copy of the redaction module's source in `src/redact/`; no new dependency).** See "Secrets, personal and sensitive information" in the README.

- Requests to an answer model, an embedding endpoint and a reranker, the MCP tool results, the HTTP server's answers and the command line's `search` / `ask` / `entity` / `related` / `documents` pass one redaction policy. A secret is never sent to a model. A text with nothing to find is sent and printed byte for byte as before.
- **Changes behaviour:** a model on this machine or your network receives secrets and personal details masked until its `host:port` is listed in `localModels` of the redaction policy (personal details then go unmasked; secrets never do). Where a library marked `sensitive` may send is unchanged.
- **Changes behaviour:** the MCP tools now honour `sensitive`: they return no passage, entity or file of such a library.
- The command line run by an agent (the harness's stamp on its tool processes, `--reader agent` or `NEXUS_LIBRARIAN_READER=agent`) is masked as MCP results are. A pipe or a script is a person, as before.
- Results gain `redaction` (counts and one sentence) only when something was masked or withheld.
- **In the sure scope of a password, passcode, login, credentials, secrets or Wi-Fi key label everything after a name's separator is masked as one value** (the user name, marks and notes included; the name stays readable), and so is every table cell but the first: keep a user list or facts you want readable under a heading of their own. Unit figures, dates and material grades written after a name there are masked for every reader. Under a label of API keys or tokens only, and elsewhere (a line with no name and separator, the reach, a weak label), the value is the first token and a note after it stays. Group lines (`Hall 2:`, `PLC1:`) keep the sure scope. `Credentials` / `Certificates` alone is a weak label (listed, not sure); `Access` alone is not a label. A heading that begins with a plural secret word but is about the topic (`API keys overview`) gives only the listed tier: kept from models, shown to a person. `secrets` and `token(s)` are the label only as a heading of their own, with a number or with list / table / sheet / register: `Trade secrets`, `Max tokens` or `Secrets of the trade` are the listed tier. Under every password label a token after a name's separator with a strong secret's shape is masked (`V (new: W)`, `V now W`). Headings underlined with `---` / `===` and a table row headed `Password` are read.
- With a `reader`, the synchronous `Library.search` masks the passages as `searchAsync` does.
- Two tiers of secrets: passwords, keys and tokens are masked for every reader; a short door, alarm or PIN code (`secret.code`) and a listed value (`secret.listed`, below) are kept from models, agents and HTTP key holders (unless the policy's `roles.serve` grants them, each by its own name) and shown to a person at the command line, and the answer of a model is mapped back.
- Also found: a value on the line after its label, key material without its BEGIN and END lines, metadata fields by their name or label, and entity-graph ids made from a masked heading (they become opaque ids). Card numbers need a payment label.
- A passage is judged with what stood above it: a list or a table cut from its `Passwords:` line, heading or header row is masked like the whole, also in an index made by an earlier version.
- The evidence lines of the entity graph are checked inside the passage they were cut from. More labels, commands, key shapes, short codes and key layouts are found; what is not found is listed in the README.
- `status` and `doctor` print the redaction policy in force; `corpus_list`, and `list`, `status`, `scope` and `doctor` run by an agent, do not tell where a `sensitive` library lies; `--reader=agent` is read, and an unknown form of the option is refused.
- Every route judges a passage by one function with the same context; the heading trail is joined to the text only after the guard. What is masked is decided on the stored text: a masked copy is not read by the rules again, and the answer model's copy is masked from the stored passage with the reader's limits on top.
- A label has two scopes. Sure (masked for every reader): a heading's section, or the block a lead-in (`Passwords:`, `**Passwords**`) introduces; group lines (`Hall 2:`) do not end it. Reach (to the next heading): a value with a secret's shape is `secret.listed`. A heading also labels its section when it begins with the plural (`Passwords 2026`) or names a list (`Password list`); `Password policy` labels nothing. Table columns under a label are covered, and a table or comma block broken by blank lines keeps its header.
- Citations are composed from guarded parts and are not read again as `label: value`.
- The rules mask what they recognise: a list under a heading or column they do not know is not found (declare it in the policy file). The cost of the reach: after a password list, `name: value` lines with a secret's shape in the rest of that section are masked for models and agents, and shown to a person. Lines that follow a list with nothing between are read as part of it.
- Not covered: page pictures sent for reading scanned pages, and what is stored on disk.

## 0.13.4

**Fixes two things 0.13.3 got wrong on a search with `perDocument` / `dedupe` and a reranker: the passage that answers could go unscored.**

- With an `embedding` block, at default settings: 0.13.3 counted each passage under the similarity floor (one that only the reranker can let into the list) as a document of its own. Such passages could take most of the reranker's window (21 or 22 of 24 places in our test libraries), passages of a long document that matched the question were left out, and the best answer could be missing from the result, although 0.13.2 returned it first. A question that only the meaning leg could answer could also lose the passages the reranker used to let in.
- With or without an `embedding` block: 0.13.3's default gave half of the window to one passage per document, and that cost deep passages of long documents their places. In a test with one long document whose answering passage stands late in the fused order and 20 short documents (`topN` 24), the answering passage was not scored; 0.13.2 scored it and showed it first.
- **The default of `rerank.documentSlots` is now 4** (never more than half of `topN`, rounded down), not `"half"`. Fewer documents are sure of a place: 4 instead of 12 at `topN` 24. `"half"` is still a value and means what it meant; `0` is still the plain fused window.
- Only the documents of the list get a place of their own. The passages under the floor get the places the list leaves, and at least 4 (at most `documentSlots`) even when the list fills the window, so a passage found by meaning only is still scored. At least 3 places stay with the list.
- A place is taken from the fused order only for a document that would otherwise have no passage in the window, and it is the lowest-ranked passage of the document with the most passages there that gives way.
- **The price, not removed:** a place given to a document, or kept for a passage under the floor, is taken from another passage, and that one can be the passage that answers. A higher `documentSlots` covers more documents and costs long ones more.
- `documentSlots` set to `null`, an object or a list in the top-level `rerank` block is now refused, as it is on a library (before, it was read as unset).
- `status` and `doctor` name where the value in force comes from when a library sets a smaller one (before, "set by library" named a library whose value was not used). The report gains `documentSlotsFrom` in that case.
- A correction to the 0.13.3 notes: `documentSlots: 0` gives the reranker 0.13.2's window, not always 0.13.2's output. With `perDocument` 2 or 3 and `keepFused` above 0 the result can differ, because the `keepFused` change of 0.13.3 stays.
- Stored passages and vectors stay valid.

## 0.13.3

**With a reranker, one result per document no longer loses a document because the window was full.**

- What 0.13.2 did wrong: with `perDocument` / `dedupe` the reranker's window became the best `topN` passages. A few long documents could fill it. A document further down was then never scored and could be missing from the first `k` results, although 0.13.1 had returned it near the top. A passage that only the reranker can let into the list (found by meaning only, under the floor) was not sent at all, so it was not shown.
- New key `rerank.documentSlots` (a number from 0 to `topN`, or `"half"`; default `"half"`): that many places of the window hold the best passage of one document each, the rest are filled with the next passages in fused order. A library may set its own in `rerank.documentSlots` of its entry; of the libraries a search reads the largest value counts. 0 gives the window of 0.13.2. The `rerank` object of a result gains `documentSlots`, and `status` and `doctor` show the setting when it is set (unset, their output is as before).
- The meaning-only passages that 0.13.1 would have sent (there was room behind one passage per document) keep places in the window, at most `documentSlots` of them. The rule that lets one into the list is unchanged.
- `keepFused` with `perDocument` above 1: a protected document now shows its best passage after reranking. Before, the protected place went to the passage that was first in the fused order, and a better passage of the same document could be left out. So with a large `perDocument` the result is no longer always the one of the same search without the option.
- `ask --per-document` and `ask --dedupe` are now honoured by the search that feeds the answer. They were accepted and ignored.
- A search without `perDocument` / `dedupe`, and a search whose reranker is not used or does not answer, are as before. Stored passages and vectors stay valid.

## 0.13.2

**With a reranker, one result per document now shows the passage the reranker rates highest.**

- Before, `perDocument` / `dedupe` (`--per-document` / `--dedupe`) kept each document's best passage of the fused order first and sent only those to the reranker. The passage the reranker would have preferred could already be gone, and its document then stood lower than it should.
- Now the reranker scores the passages first and the option is applied to the reranked order (the blend that `blend` and `blendBy` set). This holds for every reranker provider, for `search` and `answer`, on the command line, the API and the HTTP routes. The `rerank` object of such a result gains `"perDocumentAfter": true`.
- Nothing changes without a reranker, or when the reranker fails, is switched off or is skipped. A search without the option is unchanged too.
- `topN` counts passages, as it says. With the option, several of them can be from one document, so fewer documents may be scored than before; documents past the window follow in the fused order without a `rerankScore`, as far as `k` needs them.
- `keepFused` protects the same places as before. A protected document is shown with its passage that ranks highest after reranking, which need not be the passage the fused order had first (for example a table the reranker scores low).
- A document with several passages and no other match is now sent to the reranker, which picks the passage. Before, one passage was left and no request was made.
- A passage the reranker let in (`admittedBy: "rerank"`) can no longer appear as a second result of a document you asked one result of.

## 0.13.1

**SECURITY. In versions 0.3.0 to 0.13.0, `index --dry-run` could send your later questions to a new host without `--yes`.**

- When `embedding.baseUrl` had been changed to a host outside this machine and private networks, `index --dry-run` skipped the question for `--yes` and recorded the new host with the stored vectors. The next search then sent its question to that host. The README said this could not happen. It happened when every passage already had a vector (nothing was left to embed).
- Fixed: a dry run changes nothing. It now says that the host would change and that a real run needs `--yes`.
- If you changed the host of a library and ran only `index --dry-run`, run `doctor` to see the host your questions go to. If you do not want that host, set `embedding.baseUrl` back and run `index`.

**The candidate pool can be set.**

- `wordDepth` (1 to 200; default 12, as before) and `fusedDepth` (1 to 200; default: unset, as before), at the top level or for one library. `wordDepth` is how many passages the word leg proposes; `fusedDepth` is how many passages of the fused order each library hands on to the per-document rules, the reranker's window and the result (a larger `k` of a call still gets `k`). `LIBRARIAN_LEX_DEPTH` and `LIBRARIAN_SEM_DEPTH` work as before and win. The neural leg's depth stays `embedding.depth`.
- `doctor` and `status` print a `candidate pool:` line when one of these three is configured (JSON: `pool`). A value that cannot be used is ignored and named there.

**A reranker with the Workers AI request shape.**

- `rerank.provider: "workers-ai"`: `POST {baseUrl}/{model}` with `{ query, contexts: [{ text }] }`, the account in `accountId` or in the variable named by `accountIdEnv`. The same rules as the other endpoints: an outside host needs `"private": false` and https, a `sensitive` library may not use it, the fused order is kept when it fails.
- `rerank.blendBy: "similarity"` mixes the passage's meaning similarity with the reranker's score, `(1 - blend) * similarity + blend * score`, in place of the two ranks. `rerank.keepFused` sets how many of the first passages of the fused order are always kept (default 3, 0 = none). Both work with every provider; unset, the order is as before. The `rerank` object of a result gains `blendBy` when the similarity was used.

**Titles for `provider: "gemini"`.**

- A document with no title in its metadata or front matter is now sent with its first heading (a Markdown file's first `# ` heading, else the first heading recorded for one of its passages; spreadsheets excepted), else with its file name without the ending and without a trailing hash-like part. Before, it was the file name as it is.
- **An existing library on this provider needs `index --force` to send the better titles.** A title is not part of a passage's key, so a plain `index` embeds nothing again. Stored vectors stay valid until you do.

**Fixes.**

- `index <library>` with an id that is not registered prints `No library "..."` and exits 3. It printed nothing and exited 0.
- When `answer.maxContextChars` left passages out of what the answer model was sent, the answer's `sources` still listed them. A model's answer now lists only the passages it was sent; `hits` still holds all of them.
- The README said a question never waits on a rate limit. It is sent once more when the wait fits its time limit (4 s by default).

The values of a wider pool with a hosted reranker (README: "Recommended hosted settings") have not been measured with this package.

## 0.13.0

**How much an answer reads can be set in the configuration.**

- `answer.passages` (1 to 20; default: unset, which means 6 as before): the number of passages `ask` retrieves and answers from when the caller names none. `ask -k`, `k` of `corpus_answer`, of the HTTP `/v1/answer` route and of `answer()` always wins. Passage search is not affected.
- `answer.maxPassageChars` (100 or more; default: unset, no cut): each passage is cut to this many characters in what the answer model is sent. What is returned to you stays whole.
- With an `answer` block, `doctor` and `status` print an `answer reads:` line with the values in effect (JSON: `answerLeg.reads`).

**Google's task types, as an opt-in provider.**

- `embedding.provider: "gemini"` uses Google's own embedding methods: passages are sent as `RETRIEVAL_DOCUMENT` with the document's title, questions as `RETRIEVAL_QUERY`. `baseUrl` is optional; `batch` at most 100.
- The vector file records the task types. Changing an existing library to this provider does not re-embed by itself: its vectors are not searched (`doctor`: `neural reindex`, the modes do not match) until `index` is run, which asks for `--yes` for an address outside your network. Libraries that do not name the provider keep their requests, passage keys and vectors.

**`index` waits out a rate limit.**

- On HTTP 429, or a 503 that says when to come back, it waits as long as the endpoint asks (`Retry-After`, or a Google error body's `retryDelay`), with a backoff from 2 s to 60 s, prints one line per wait, and continues. `embedding.rateLimitWaitMs` (default 600000, 10 minutes; 0 = only the short retries as before) limits the waits of one library's run. A run that stops keeps what it embedded.
- `embed()` of the programmatic API takes `onWait`.

**Fixes.**

- A Markdown page that opens with a `---` rule followed by a line such as `Note:` or `Warning:` (or `Caution:`, `Danger:`, `Important:`, `Attention:`, `Notice:`, `Tip:`, `Hint:`, `Remember:`, `NB:`, written with a capital) is no longer taken for front matter, and neither is a block with a list at the left edge under a key that already has a value. 0.12.3 and 0.12.4 could hide such text. Only the files concerned are read again; an entry that opens with real front matter is looked at once and kept. `note:` in small letters stays a key.
- The README said a worker thread of your own program may use the built-in runtime once the main thread had "asked for the librarian". Importing the package or calling `createLibrarian()` is not enough: the main thread must have used a built-in model, run `doctor`, `status` or `list` on a library with one, or started the MCP search worker, before that worker was started (or start the process with `ORT_DISABLE_TELEMETRY=1`).

**Recommended hosted settings**, measured on 22 December 2026 (README: "Recommended hosted settings"): `gemini-embedding-001` with 1536 dimensions, `answer.passages` 14, `answer.maxContextChars` 32000, `lexWeight` 0.5, no `rerank` block. They were measured with the OpenAI-compatible address, not with `provider: "gemini"`, which has not been measured.

## 0.12.4

**SECURITY. Versions 0.11.0 to 0.12.3 with `"provider": "local"` (the built-in embedder, and from 0.12.0 the built-in reranker) let the optional runtime send its own usage telemetry.** `onnxruntime-node` 1.31.x has this telemetry on by default and these versions did not switch it off, although the README said "no telemetry". Observed on Linux with 0.12.3: while `index` ran, the host `mobile.events.data.microsoft.com` was looked up, and a device id and an event file were written under the home folder, in `.cache/Microsoft/DeveloperTools/.onnxruntime/`. What the runtime sends was not captured, so nothing is claimed about its content. A library with an embedding or reranking endpoint, or with neither, never loads this runtime. **If you run one of those versions, set `ORT_DISABLE_TELEMETRY=1` in the environment of the process before it starts** (for an MCP server: in the `env` of its registration). The folder under the home folder can be deleted.

- The librarian now sets `ORT_DISABLE_TELEMETRY=1` for the process before the runtime can load, also before the worker threads it starts itself (the embedding worker and the MCP server's search worker). A value you had set is replaced.
- In a worker thread of your own program the variable cannot be set for the process. If it is not there already, the built-in runtime is now refused in that thread, with a one-line fix: start the process with `ORT_DISABLE_TELEMETRY=1`, or create the librarian from the main thread. The search then answers from words, as for any runtime that cannot run. Writing `process.env` inside the thread does not count.
- `doctor` and `status` print one `runtime telemetry:` line for a built-in embedder or reranker.
- `key add` and `key revoke`: a lock is no longer taken over only because it is old. It is taken over when the process it names is not running and it is older than 5 seconds, or, when it names no process that can be asked about, after a minute. A command removes only its own lock. Before, a command that was held up for more than 5 seconds could lose its lock, and one of two changes was lost. If a command was killed and its process number now belongs to another running program, delete `<key file>.lock` by hand.
- A load that runs out of time names the limit as well as the time the load has run. It said the second time was the limit.
- After a failed or timed-out built-in embedder, `doctor` no longer advises checking an endpoint.
- `status` counts a new file whose metadata is not read yet without a search first.
- Front matter is also recognised with `#` comment lines, a quoted key, a namespaced key (`dc:title`), an apostrophe in a key, and `...` as the closing line. A blank line before the first key still means "not front matter". Markdown files that 0.12.3 stored with such a block as passage text are cut again; no other file is read for this, apart from the odd one whose text looks like such a block, which keeps its passages.
- `doctor` reports sidecar keys that hold lists or objects apart from keys that could be declared.

## 0.12.3

- A front matter block at the start of a Markdown file is metadata only. It is no longer a passage: a search does not find its words, and no hit or answer shows it. A library with a `metadata` block reads its values as before. If a title or another value should be found by its words, write it in the text of the document too. A block counts as front matter when `---` is the first line, a `key: value` line follows at once, every line is a key, a blank line, a list item or an indented line, and `---` closes it within 100 lines. A page that only starts with a horizontal rule keeps its text.
- HTML comments and empty anchors (`<a id="..."></a>`, `<a name="..."></a>`) in Markdown are no longer part of a passage, a heading or an answer. The line numbers of a passage are still the line numbers of the file. Comments and anchors written as code stay, and so does a comment that is never closed.
- `doctor` and `status` say how many files a search finds whose metadata is not read yet. A search never reads metadata, so a new or changed file carries it only after `nexus-librarian index`.
- `doctor` names the sidecar keys that are no declared field and were therefore ignored.
- A library with no front matter, comment or anchor keeps its passages and its stored vectors. Nothing is rebuilt. A Markdown file that has them is cut again on the next search or `index`, and with neural embeddings its changed passages need `nexus-librarian index` to get vectors again.

## 0.12.2

- `doctor` and `index` (with `--verify-adopt`) now follow the same wait rule as questions. In 0.12.1 they waited a fixed 60 seconds for the built-in embedder or reranker, ignored `LIBRARIAN_LOAD_WAIT_SEC`, and on a timeout said the next question would find the model ready, which is not true for a command that ends. The variable is now the limit of the load, and a timeout names it and promises nothing. A program that sets `coldWaitMs` gets the same from `prepare()`. The 0.12.1 note below says a command-line question waits; this is the correction for the two commands that load a model without asking a question.
- `eval` prints one line starting with `NOTE:` when some of its cases ran without the neural leg or without the reranker that the configuration asks for: how many, and why. Before, the lower scores looked like the quality of the library. The scores and the exit code are unchanged.
- A `LIBRARIAN_LOAD_WAIT_SEC` under 3 now holds for every question of a run. Before, only the first one kept to it; later ones waited up to 3 seconds.
- Long-lived use (library, `serve`, MCP server) behaves as before.

## 0.12.1

- A command-line question now waits for the built-in embedder or reranker to load, up to 60 seconds (`LIBRARIAN_LOAD_WAIT_SEC`). It used to give up after about 3 seconds, answer from words only and promise that the next question would find the model ready, which is not true for a process that ends. If the load fails or takes too long, the note says what was not used and why. Long-lived use (library, `serve`, MCP server) keeps the short wait.
- A reranker admits a passage under the embedding floor only when at least 3 listed passages are in its window. In a thin list a passage with a very low score could come in.
- The extractive answer no longer uses a heading or a document header as a sentence while there is prose to use, and no longer cuts a sentence after `No.`, `no.`, `Rev.`, `Fig.` or `Sec.` before a number or a bracket. A header fragment could appear in an answer when it ranked after the prose.
- A relative `modelDir` is now taken from the folder of the configuration file that names it, and `~/` is the home directory. Both used to be refused.
