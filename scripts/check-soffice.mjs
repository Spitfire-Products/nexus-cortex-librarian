#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// CLIENT CHECK for the PDF copies of Word files: does THIS server's LibreOffice do what `nexus-librarian index` needs of it?
//
//   node node_modules/@nexus-cortex/librarian/scripts/check-soffice.mjs [--soffice /path/to/soffice] [--fontconfig /path/to/fonts.conf] [--timeout 120]
//
// It builds a small 3-page test document (a Word file, 4 paragraphs a page, page breaks between the pages) in a temporary folder, renders it with the REAL converter exactly as the librarian does
// (the same argument list, a fresh profile, a time limit, its own process group), reads the PDF with the librarian's PDF reader, maps the 12 paragraphs to pages with the librarian's page map, and checks every paragraph is on the page it was written on.
// A second test document names Calibri, Arial and Times New Roman and is rendered in the SAME converter process (a batch, as `index` does); the PDF's embedded font names say whether this server has the metric-compatible faces (Carlito, Liberation Sans, Liberation Serif)
// that make a page number equal Word's own: `fontCheck: PASS`, or `fontCheck: WARN: ...` (exit code 0: it works, but page numbers will differ from Word) with the README recipe to install the fonts.
// It prints PASS or FAIL with the counts, the converter's version and the batch time, and exits 0 (PASS, also with a font WARN) or 1 (FAIL; 2 = wrong arguments). It reads and writes nothing outside its own temporary folder, makes no network call and needs no library to be set up.
// If it fails, read the line after FAIL: the usual causes are no LibreOffice on the machine (install it, or pass --soffice), a runtime older than Node.js 22 (the PDF reader needs it), a converter that cannot start without a display (use the headless package), or a time limit that is too short for a cold start (--timeout 300).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
if (args.includes('--help') || args.includes('-h')) { console.log('usage: node check-soffice.mjs [--soffice /path/to/soffice] [--fontconfig /path/to/fonts.conf] [--timeout seconds]\nChecks that LibreOffice can render Word files to PDF (in one batch), that the librarian can read the pages back, and whether the fonts Word documents use are available.'); process.exit(0); }
for (const a of args) if (a.startsWith('-') && !['--soffice', '--fontconfig', '--timeout', '--help', '-h'].includes(a)) { console.error(`check-soffice: unknown option ${a}`); process.exit(2); }
const fontconfig = flag('--fontconfig');
const timeoutSec = flag('--timeout') === undefined ? 120 : Number(flag('--timeout'));
if (!Number.isFinite(timeoutSec) || timeoutSec < 1) { console.error('check-soffice: --timeout must be a number of seconds, 1 or more'); process.exit(2); }
if (args.includes('--soffice') && !flag('--soffice')) { console.error('check-soffice: --soffice needs a path'); process.exit(2); }
if (args.includes('--fontconfig') && !flag('--fontconfig')) { console.error('check-soffice: --fontconfig needs the path of a fonts.conf'); process.exit(2); }

const say = (t) => console.log(t);
const fail = (why, code = 1) => { say(`FAIL: ${why}`); process.exit(code); };

// the librarian itself (the package's own build; LIBRARIAN_CHECK_ENTRY lets the package's tests point at another build)
const here = path.dirname(fileURLToPath(import.meta.url));
const entry = process.env.LIBRARIAN_CHECK_ENTRY ? pathToFileURL(path.resolve(process.env.LIBRARIAN_CHECK_ENTRY)).href : pathToFileURL(path.join(here, '..', 'dist', 'index.js')).href;
let lib;
try { lib = await import(entry); } catch (e) { fail(`the librarian could not be loaded (${String(e?.message ?? e).split('\n')[0]}); build it first (npm run build) or run this from an installed package`); }
for (const n of ['findSoffice', 'sofficeVersion', 'convertMany', 'converterEnv', 'readPdfPages', 'canReadPdf', 'mapPassagesToPages', 'pdfFontNames', 'embeddedStandsFor']) if (typeof lib[n] !== 'function') fail(`this build of the librarian has no ${n}: PDF copies need @nexus-cortex/librarian 0.6.0 or newer`);

say('nexus-librarian: PDF copy check');
const found = lib.findSoffice(flag('--soffice') ? { soffice: flag('--soffice') } : {}, process.env);
if (!found.ok) fail(`${found.reason}. Install LibreOffice (the "libreoffice-writer" package is enough on Linux) or pass --soffice /path/to/soffice`);
const env = lib.converterEnv(process.env, fontconfig ? path.resolve(fontconfig) : undefined);
const version = lib.sofficeVersion(found.path, env, 30000);
say(`  converter: ${found.path} (${version ?? 'version not reported'})`);
const reading = await lib.canReadPdf();
say(`  PDF reading: ${reading.ok ? 'ok' : 'NOT available'} (Node.js ${process.version})`);
if (!reading.ok) fail(`this runtime cannot read PDF files (${reading.reason ?? 'unknown reason'}); use Node.js 22 or newer`);

// the test document: 3 pages of 4 paragraphs, a page break before the first paragraph of pages 2 and 3
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const sentences = [
  'The pin gauges are calibrated every twelve months against a certified master set that is kept locked in the controlled cabinet.',
  'A gauge that fails its check is tagged red, removed from the shop floor and reported to the quality engineer on the same shift.',
  'Calibration certificates arrive from the external laboratory and are filed by serial number in the quality binder by the clerk.',
  'The weekly inspection walk covers the cleaning checklist, the torque wrench log and the condition of every fire extinguisher.',
  'Operators sign the shift log before leaving, and the supervisor countersigns it once the open items have been handed over.',
  'Records of the inspection are scanned each Friday, stored for ten years and made available to auditors on request.',
  'New operators first read the work instruction, then watch a trained colleague, then perform the task under observation.',
  'Training is recorded on the competence matrix, which the line lead reviews every quarter together with the plant manager.',
  'A deviation from the written procedure needs an approved concession before the affected lot is released to the customer.',
  'Suppliers are re-evaluated yearly on delivery performance, defect rate and the speed of their corrective action replies.',
  'Nonconforming parts are moved to the red cage, counted, labelled with the lot number and reviewed by the disposition board.',
  'The internal audit schedule is published in January and every department is audited at least once before the end of the year.',
];
const paras = []; // { text, page }
sentences.forEach((t, i) => paras.push({ page: Math.floor(i / 4) + 1, text: `Zqcheck${i + 1}x ${t}` }));   // (the code is the FIRST word: a converter's text layer drops lines that repeat at the foot of every page, and a code at the end of each page's last paragraph would look like one)
const topics = [1, 2, 3];
const body = paras.map((q, i) => `<w:p><w:pPr>${i % 4 === 0 && i > 0 ? '<w:pageBreakBefore/>' : ''}</w:pPr><w:r><w:t xml:space="preserve">${q.text}</w:t></w:r></w:p>`).join('');
const docx = zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
}, { level: 1 });

// the font test document: three paragraphs, each set in one font Word documents use most
const asked = ['Calibri', 'Arial', 'Times New Roman'];
const fontBody = asked.map((f, i) => `<w:p><w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/></w:rPr><w:t xml:space="preserve">Zqfont${i + 1}x this paragraph is set in ${f} so the converter has to find a face for it.</w:t></w:r></w:p>`).join('');
const fontDocx = zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${fontBody}<w:sectPr/></w:body></w:document>`),
}, { level: 1 });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'librarian-check-'));
try {
  const file = path.join(work, 'Check document.docx'); fs.writeFileSync(file, docx); const fontFile = path.join(work, 'Font check.docx'); fs.writeFileSync(fontFile, fontDocx);
  say(`  rendering the ${topics.length}-page test document and the font test document in ONE converter process (time limit ${timeoutSec} s per file; the first start of LibreOffice on a machine is the slowest) ...`);
  const [r, rf] = await lib.convertMany(found.path, [file, fontFile], { timeoutSec, env });
  if (!r.ok) fail(r.reason ?? 'the conversion failed');
  say(`  batch time: ${((r.ms ?? 0) * 2 / 1000).toFixed(1)} s for 2 files (${r.pdf.length} bytes for the 3-page document)`);
  let copy;
  try { copy = await lib.readPdfPages(r.pdf); } catch (e) { fail(`the converter wrote a PDF the librarian could not read (${String(e?.message ?? e).split('\n')[0]})`); }
  say(`  the PDF has ${copy.total} pages (expected ${topics.length})`);
  if (copy.total !== topics.length) fail(`expected ${topics.length} pages, the PDF has ${copy.total}: the page breaks were not honoured, or the document was laid out differently (fonts?)`);
  // 1. the marker of each paragraph is on its page (read straight from the PDF), 2. the librarian's page map puts each paragraph on its page
  let straight = 0; for (const q of paras) if (copy.pages[q.page - 1].includes(q.text.split(' ')[0])) straight++;
  const map = lib.mapPassagesToPages(copy.pages, paras.map((q) => q.text));
  let right = 0; map.passages.forEach((p, i) => { if (p.page === paras[i].page) right++; });
  say(`  text found on the expected page: ${straight} of ${paras.length} paragraphs`);
  say(`  page map: ${right} of ${paras.length} passages on the right page (${map.approx} approximate)`);
  if (straight !== paras.length) fail(`only ${straight} of ${paras.length} paragraphs were found in the PDF text on their page: the converter's PDF has no usable text layer, or the layout differs from what was written`);
  if (right !== paras.length) fail(`the page map put ${paras.length - right} of ${paras.length} paragraphs on another page than they were written on`);
  // the fonts: a page number equals Word's own only when the faces the document asks for (or ones with the same letter widths) are installed
  if (!rf.ok) fail(`fontCheck: the font test document could not be rendered (${rf.reason ?? 'unknown reason'})`);
  const embedded = lib.pdfFontNames(rf.pdf); const missing = asked.filter((f) => !lib.embeddedStandsFor(f, embedded));
  if (!embedded.length) say('fontCheck: WARN: the PDF names no fonts the check could read (inconclusive): see the font recipe in the README if page numbers differ from Word');
  else if (missing.length) say(`fontCheck: WARN: ${missing.map((f) => `asked for ${f}, the PDF embeds ${embedded.filter((e) => !asked.some((a) => lib.embeddedStandsFor(a, [e]))).join(', ') || embedded.join(', ')}`).join('; ')}: page numbers will differ from Word: install the fonts (README recipe)`);
  else say(`fontCheck: PASS (embedded: ${embedded.join(', ')})`);
  say(`PASS: ${version ?? 'LibreOffice'} renders Word files to PDF here, and every passage of the test document got the page it is on (${right} of ${paras.length}).`);
} finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* temporary */ } }
