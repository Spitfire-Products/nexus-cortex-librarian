// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// Seeded documents for the test that nothing 0.14.0 masked is shown to a model or an agent (release0141.test.ts), and `maskedOf`, which reads from an output which characters were masked. Everything is invented.

const j = (...p: string[]): string => p.join('');
const SEPARATORS = [' -> ', ' => ', ' → ', ': ', ' = ', ' | ', ' - ', ' – ', ' — ', ' / '];
const LABELS = ['Passwords:', 'Passwords:', 'Passwords:', '**Passwords**', '## Passwords', 'Use these passwords:', 'HMI passwords:', 'Credentials:', 'Login credentials:', 'Door codes:'];
/** what stands between two paragraphs: the lines 0.14.0 and this version read as blank, and rules that are no blank line */
export const GAPS = ['', '   ', '\t', '\u00a0', '\u3000', '\u2003', '\f', '\ufeff', '---', '----', '===', '***'];
const NAMES = ['alice', 'bob', 'carol', 'HMI 3', 'PLC1', 'Panel 2', 'unit7', 'Wi-Fi', 'spare', 'admin'];
const USERS = ['admin', 'operator', 'root', 'service', 'jsmith'];
const SENTENCES = ['The press shop keeps its sheets in the office.', 'Ask the shift lead before you change anything here.', 'The rest of this page is about the stores and the yard.'];
const FACTS = ['Owner: J. Smith', 'Revision: RevC2', 'Supply: 24VDC', 'Material: S355J2+N', 'Note: change these in May', 'Timeout: 30 s', 'Zone: north hall', 'Stores and yard'];
const AFTER_MAIL = [' !!##', '!!', ' (ask first)', ', after six', ' #2', ' *', ' §§', ''];

export function document(seed: number): string {
  let s = (seed * 2654435761) % 2147483648;
  const rand = (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  const pick = <T>(a: readonly T[]): T => a[rand(a.length)]!;
  const chars = (n: number, a: string): string => Array.from({ length: n }, () => a[rand(a.length)]).join('');
  const strong = (): string => j('V', chars(3, 'abcdefghjkmnpq'), '#', chars(2, 'ABCDEFGH'), chars(3, '0123456789'), chars(3, 'rstuvwyz'));
  const plain = (): string => pick([j('marm', 'alade'), j('harb', 'our'), j('sun', 'flower'), j('peli', 'can'), j('zq', chars(5, 'abcdefgh'))]);
  const weak = (): string => j(pick(['kettle', 'valve', 'pump']), chars(2, '0123456789'), pick(['', 'x', '!']));
  const value = (): string => [strong, plain, weak][rand(3)]!();
  const gap = (): string => (rand(2) ? '' : pick(GAPS));
  const mail = j('zq.', 'abc', '@', 'example.org');
  const label = pick(LABELS); const sep = pick(SEPARATORS); const mark = pick(['', '  ', '- ', '', '']);
  const many = rand(3) === 0 ? 30 + rand(21) : 1 + rand(4);
  const lines = ['# Sheet', '', label, ...(rand(4) === 0 ? [gap()] : []), ...Array.from({ length: many }, () => `${mark}${pick(NAMES)}${rand(5) === 0 ? pick(SEPARATORS) : sep}${value()}`)];
  for (let p = 1 + rand(4); p > 0; p--) {
    lines.push(gap());
    // (a long stretch of prose now and then, so that the splitter cuts between the list and what follows it)
    if (rand(6) === 0) lines.push(Array.from({ length: 14 + rand(10) }, () => pick(SENTENCES)).join(' '), gap());
    for (let i = 1 + rand(4); i > 0; i--) {
      lines.push([
        () => `${pick(NAMES)}${pick(SEPARATORS)}${plain()}`, () => `${pick(NAMES)}: ${strong()}`, () => `${pick(NAMES)} / ${pick(USERS)} / ${value()}`, () => value(), () => `${pick(USERS)} ${value()}`,
        () => `${pick(['Mail', 'Contact'])}: ${mail}${pick(AFTER_MAIL)}`, () => pick(SENTENCES), () => pick(FACTS), () => `- ${pick(NAMES)}: ${value()}`,
      ][rand(9)]!());
    }
  }
  return lines.join('\n') + '\n';
}

const PLACEHOLDER = /\[(?:SECRET|PERSONAL|SENSITIVE|BLOCKED):[^\]\n]*\]/g;
/** Which characters of `source` are not in `out`: found by walking the literal pieces between the placeholders, line by line. undefined = the two cannot be laid over each other. */
export function maskedOf(source: string, out: string): Uint8Array | undefined {
  const hidden = new Uint8Array(source.length);
  const one = (s: string, o: string, base: number): boolean => {
    if (s === o) return true;
    const parts = o.split(PLACEHOLDER); if (parts.length < 2 || !s.startsWith(parts[0]!)) return false; let pos = parts[0]!.length;
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i]!; const last = i === parts.length - 1; const at = last ? s.length - p.length : p === '' ? pos : s.indexOf(p, pos + 1);
      if (at < pos || (last && !s.endsWith(p))) return false; hidden.fill(1, base + pos, base + at); pos = at + p.length;
    }
    return true;
  };
  const s = source.split('\n'); const o = out.split('\n');
  if (s.length !== o.length) return one(source, out, 0) ? hidden : undefined;
  for (let k = 0, base = 0; k < s.length; base += s[k]!.length + 1, k++) if (!one(s[k]!, o[k]!, base)) return undefined;
  return hidden;
}
