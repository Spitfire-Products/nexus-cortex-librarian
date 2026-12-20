// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Text formats keep the 0.1 behaviour: chunkBaseline01.json was produced by the 0.1.2 chunker BEFORE the extraction layer touched it. Ids, headings and TEXT are byte-for-byte those of 0.1.2. Only the `end` line of a second or later pack inside one section was corrected in 0.8.1 (0.1.2 to 0.8.0 over-extended it by the lines already used; the old file pinned the defect).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { chunkText } from '../../src/chunk.js';

const md = `# Title\n\nIntro paragraph that is long enough to be a chunk of its own here.\n\n## Setup\n\nStep one: install the thing and check the version number twice.\n\nStep two: configure the thing using the settings file provided.\n\n### Deep\n\nDeep section text with enough characters to survive the filter.\n\n## Appendix\n\nshort\n\n## Last\n\n${'Long paragraph words go here. '.repeat(30)}\n\n${'Second long paragraph content. '.repeat(30)}\n`;
const html = '<h1>Alpha</h1><p>Paragraph one has plenty of text for the chunker.</p><h2>Beta</h2><p>Another paragraph with enough text to count as a chunk.</p>';
const adoc = '= Doc\n\nA paragraph in an asciidoc file that is long enough.\n\n== Part\n\nMore text in the part section that is also long enough.\n';

describe('chunkText on text formats', () => {
  it('produces exactly the 0.1 chunks (ids, lines, headings, text) and no loc field', () => {
    const now = { md: chunkText('/c/a.md', md), html: chunkText('/c/b.html', html, '.html'), adoc: chunkText('/c/c.adoc', adoc, '.adoc'), small: chunkText('/c/d.md', md, '.md', 200) };
    const baseline = fs.readFileSync(new URL('./chunkBaseline01.json', import.meta.url), 'utf8').trim();
    expect(JSON.stringify(now)).toBe(baseline);
    expect(JSON.stringify(now)).not.toContain('"loc"');
  });
  it('stamping a loc is opt-in: a markdown file containing marker-looking lines is not stamped', () => {
    const withMarker = '# T\n\n<!-- p:3 -->\n\nSome paragraph text that is certainly long enough to be kept.\n';
    const c = chunkText('/c/e.md', withMarker); expect(c.every((x) => x.loc === undefined)).toBe(true);
    expect(c.map((x) => x.text).join('\n')).toContain('<!-- p:3 -->');
  });
});
