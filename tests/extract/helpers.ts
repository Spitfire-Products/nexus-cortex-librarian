// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Deterministic fixture builders for the extraction tests: OOXML packages are zipped from hand-written XML with fflate, PDFs come from a small hand-written generator. Nothing here reads a real document; every planted fact is a unique token.
import { zipSync, strToU8 } from 'fflate';
import { DEFAULT_EXTRACT_CONFIG, type ExtractConfig, type ExtractContext } from '../../src/extract/index.js';

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function zipOf(files: Record<string, string | Uint8Array>, level: 0 | 1 | 6 = 1): Uint8Array {
  const o: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) o[k] = typeof v === 'string' ? strToU8(v) : v;
  return zipSync(o, { level });
}

export function ctxOf(bytes: Uint8Array, file: string, config: Partial<ExtractConfig> = {}, signal?: AbortSignal): ExtractContext {
  return { file, size: bytes.length, sha256: 'test', bytes, config: { ...DEFAULT_EXTRACT_CONFIG, ...config }, signal: signal ?? new AbortController().signal, tools: {}, log: () => undefined };
}

// ---------------------------------------------------------------- DOCX
const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"';

export interface PCfg { style?: string; num?: { id: number; lvl?: number }; lr?: boolean; brPage?: boolean; pageBreakBefore?: boolean }
export function wp(text: string, c: PCfg = {}): string {
  const ppr = (c.style ? `<w:pStyle w:val="${c.style}"/>` : '') + (c.pageBreakBefore ? '<w:pageBreakBefore/>' : '') + (c.num ? `<w:numPr><w:ilvl w:val="${c.num.lvl ?? 0}"/><w:numId w:val="${c.num.id}"/></w:numPr>` : '');
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}<w:r>${c.brPage ? '<w:br w:type="page"/>' : ''}${c.lr ? '<w:lastRenderedPageBreak/>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}
export function wtable(rows: string[][]): string {
  return '<w:tbl><w:tblPr/>' + rows.map((r) => '<w:tr>' + r.map((c) => `<w:tc><w:p><w:r><w:t>${esc(c)}</w:t></w:r></w:p></w:tc>`).join('') + '</w:tr>').join('') + '</w:tbl>';
}
export function textBoxPara(text: string): string {
  const inner = `<w:txbxContent><w:p><w:r><w:t>${esc(text)}</w:t></w:r></w:p></w:txbxContent>`;
  return `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx>${inner}</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox>${inner}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
}
const STYLES = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${WNS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/></w:style>`).join('')}</w:styles>`;
const NUMBERING = `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${WNS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="-"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="-"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;

/** One cell of a header table: text (or several lines = several paragraphs), a column span, a vertical merge (`restart` starts it, `cont` is a continuation cell). */
export interface HCell { t?: string; lines?: string[]; span?: number; vm?: 'restart' | 'cont' }
/** A bordered `w:tbl` as Word writes a header block: every cell has borders; `span` becomes `w:gridSpan`, `vm` a `w:vMerge`; `lines` are several paragraphs in one cell. */
export function hdrTable(rows: Array<Array<string | HCell>>): string {
  const cell = (c: string | HCell): string => {
    const h: HCell = typeof c === 'string' ? { t: c } : c; const paras = (h.lines ?? [h.t ?? '']).map((x) => (x === '' ? '<w:p/>' : `<w:p><w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r></w:p>`)).join('');
    const pr = `<w:tcPr><w:tcBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/></w:tcBorders>${h.span ? `<w:gridSpan w:val="${h.span}"/>` : ''}${h.vm === 'restart' ? '<w:vMerge w:val="restart"/>' : h.vm === 'cont' ? '<w:vMerge/>' : ''}</w:tcPr>`;
    return `<w:tc>${pr}${paras}</w:tc>`;
  };
  return '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/><w:left w:val="single"/><w:bottom w:val="single"/><w:right w:val="single"/><w:insideH w:val="single"/><w:insideV w:val="single"/></w:tblBorders></w:tblPr>' + rows.map((r) => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('') + '</w:tbl>';
}
/** The XML of a header (or footer) part around block content such as `hdrTable(...)`. */
export const hdrPart = (inner: string, tag: 'hdr' | 'ftr' = 'hdr'): string => `<?xml version="1.0" encoding="UTF-8"?><w:${tag} ${WNS}>${inner}</w:${tag}>`;

export interface DocxOpts { body: string; headers?: string[]; footers?: string[]; /** complete XML of more header parts (see `hdrPart`), numbered after `headers` */ headerParts?: string[]; macro?: boolean; extra?: Record<string, string | Uint8Array>; contentType?: string; docXmlPrefix?: string; core?: { title?: string; creator?: string } }
export function docxFixture(o: DocxOpts): Uint8Array {
  const hf = [...(o.headers ?? []).map((t, i) => ({ name: `word/header${i + 1}.xml`, tag: 'hdr', t })), ...(o.footers ?? []).map((t, i) => ({ name: `word/footer${i + 1}.xml`, tag: 'ftr', t }))];
  const files: Record<string, string | Uint8Array> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${o.contentType ?? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'}"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${hf.map((h, i) => `<Relationship Id="rIdH${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${h.tag === 'hdr' ? 'header' : 'footer'}" Target="${h.name.slice(5)}"/>`).join('')}</Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?>${o.docXmlPrefix ?? ''}<w:document ${WNS}><w:body>${o.body}<w:sectPr/></w:body></w:document>`,
    'word/styles.xml': STYLES, 'word/numbering.xml': NUMBERING,
  };
  for (const h of hf) files[h.name] = `<?xml version="1.0" encoding="UTF-8"?><w:${h.tag} ${WNS}>${wp(h.t)}</w:${h.tag}>`;
  (o.headerParts ?? []).forEach((x, i) => { files[`word/header${(o.headers ?? []).length + i + 1}.xml`] = x; });
  if (o.macro) files['word/vbaProject.bin'] = new Uint8Array([1, 2, 3, 4]);
  if (o.core) files['docProps/core.xml'] = `<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">${o.core.title ? `<dc:title>${esc(o.core.title)}</dc:title>` : ''}${o.core.creator ? `<dc:creator>${esc(o.core.creator)}</dc:creator>` : ''}</cp:coreProperties>`;
  Object.assign(files, o.extra ?? {});
  return zipOf(files);
}

// ---------------------------------------------------------------- XLSX
export type XCell = string | number | null | { f: string; v?: string | number } | { date: number };
export interface XSheet { name: string; hidden?: boolean; rows: XCell[][]; merges?: string[]; rawXml?: string }
const colL = (n: number): string => { let s = ''; let x = n; while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); } return s; };
export function xlsxFixture(sheets: XSheet[], extra: Record<string, string | Uint8Array> = {}): Uint8Array {
  const sst: string[] = []; const si = (s: string): number => { let i = sst.indexOf(s); if (i < 0) { sst.push(s); i = sst.length - 1; } return i; };
  const sheetXml = sheets.map((s) => {
    if (s.rawXml) return s.rawXml;
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((c, ci) => {
      if (c === null) return ''; const ref = colL(ci + 1) + (ri + 1);
      if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${si(c)}</v></c>`;
      if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
      if ('date' in c) return `<c r="${ref}" s="1"><v>${c.date}</v></c>`;
      return `<c r="${ref}"><f>${esc(c.f)}</f>${c.v === undefined ? '' : `<v>${c.v}</v>`}</c>`;
    }).join('') + '</row>').join('');
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${s.merges?.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;
  });
  const files: Record<string, string | Uint8Array> = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  };
  sheetXml.forEach((x, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = x; });
  // the shared strings go in last: they are only known once every sheet has been built
  files['xl/sharedStrings.xml'] = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.length}" uniqueCount="${sst.length}">${sst.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`;
  Object.assign(files, extra);
  return zipOf(files);
}

// ---------------------------------------------------------------- PDF
export interface PdfLine { text: string; x?: number; y: number; size?: number }
export interface PdfPage { lines: PdfLine[] }
const pdfEsc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
/** A minimal valid PDF 1.4 (Helvetica, one content stream per page, classic xref table). `encrypt` adds a bogus /Encrypt entry to the trailer. */
export function pdfFixture(pages: PdfPage[], o: { encrypt?: boolean } = {}): Uint8Array {
  const objs: string[] = []; const n = pages.length;
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pages.forEach((p, i) => {
    const stream = p.lines.map((l) => `BT /F1 ${l.size ?? 12} Tf ${l.x ?? 72} ${l.y} Td (${pdfEsc(l.text)}) Tj ET`).join('\n');
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map((o2) => String(o2).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R${o.encrypt ? ' /Encrypt 99 0 R' : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

/** OLE2 compound-file header (legacy .doc/.xls, or an encrypted OOXML container when `encrypted`). */
export function ole2Fixture(encrypted = false): Uint8Array {
  const head = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const body = new Uint8Array(1024); body.set(head, 0);
  if (encrypted) { const name = 'EncryptedPackage'; for (let i = 0; i < name.length; i++) body[600 + i * 2] = name.charCodeAt(i); }
  return body;
}
