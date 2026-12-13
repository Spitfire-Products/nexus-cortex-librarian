// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Generated sample documents for the browser-entry tests and tests/extract/browser-run.mjs (the same bytes go to the Node reader and to the browser). Every planted fact is a unique token.
import { docxFixture, pdfFixture, textBoxPara, wp, wtable, xlsxFixture } from './helpers.js';

export interface Sample { name: string; bytes: Uint8Array; /** a token the extracted Markdown must contain */ token: string }

export function sampleDocuments(): Sample[] {
  const docx = docxFixture({
    body: wp('Calibration of gauges', { style: 'Heading1' }) + wp('Gauge ZQBROWSER1 is checked every month.') + wp('Second page paragraph.', { lr: true }) + wtable([['Item', 'Limit'], ['Torque', '12 Nm'], ['Gap', '0.4 mm']]) + wp('first item', { num: { id: 1 } }) + textBoxPara('Boxed note ZQBOX1'),
    headers: ['Controlled copy'], footers: ['Page footer'], core: { title: 'Gauge manual', creator: 'Quality' },
  });
  const xlsx = xlsxFixture([
    { name: 'Parts', rows: [['Part', 'Qty', 'Price'], ['Bolt ZQBROWSER2', 10, 1.5], ['Nut', 25, { f: 'B3*2', v: 50 }]] },
    { name: 'Notes', rows: [['Note'], ['second sheet ZQSHEET2']] },
  ]);
  const pdf = pdfFixture([
    { lines: [{ text: 'Quality Manual', y: 740, size: 22 }, { text: 'Scope ZQBROWSER3 of the manual covers all lines.', y: 700 }, { text: 'Second line of the first page.', y: 684 }] },
    { lines: [{ text: 'Inspection results are logged on page two ZQPAGE2.', y: 700 }] },
    { lines: [{ text: '7', y: 40 }] },
    { lines: [] },
  ]);
  const csv = new TextEncoder().encode('Name,Role\nAda ZQBROWSER4,Lead\n"Smith, J",Tech\n');
  return [
    { name: 'Gauge Manual.docx', bytes: docx, token: 'ZQBROWSER1' },
    { name: 'Parts List.xlsx', bytes: xlsx, token: 'ZQBROWSER2' },
    { name: 'Quality Manual.pdf', bytes: pdf, token: 'ZQBROWSER3' },
    { name: 'people.csv', bytes: csv, token: 'ZQBROWSER4' },
  ];
}
