import { describe, it, expect } from 'vitest';
import { Bm25, stripAnswerInstruction } from '../src/bm25.js';
import { rankSemantic } from '../src/retrieve.js';

describe('stripAnswerInstruction', () => {
  it('drops trailing answer-format sentences and keeps the question', () => {
    expect(stripAnswerInstruction('Which host does the staging database fail over to? Answer with the host name only.')).toBe('Which host does the staging database fail over to?');
    expect(stripAnswerInstruction('Where do visitors park? Reply in one word. Be brief.')).toBe('Where do visitors park?');
    expect(stripAnswerInstruction('What is the fee? Please give just the number')).toBe('What is the fee?');
  });
  it('leaves real questions alone, even ones that use the same verbs', () => {
    for (const q of ['Which host does the staging database fail over to?', 'Give only the badge fee.', 'How do I answer a customer complaint? State the escalation path for night shift.',
      'What does the handbook say? Return policy for tools.']) expect(stripAnswerInstruction(q), q).toBe(q);
  });
  it('a question with a format tail finds the passage the bare question finds', () => {
    const chunks = [
      { id: 'a', file: 'it.md', rel: 'it.md', heading: 'Failover', start: 1, end: 3, text: 'The staging database fails over to host kestrel-04.' },
      { id: 'b', file: 'hr.md', rel: 'hr.md', heading: 'Parking', start: 1, end: 3, text: 'Visitors park in lot D behind the paint shop.' },
      { id: 'c', file: 'ops.md', rel: 'ops.md', heading: 'Shifts', start: 1, end: 3, text: 'Day shift starts at six. Night shift starts at eighteen hundred.' },
    ] as any;
    const b = new Bm25(chunks);
    const q = 'Which host does the staging database fail over to? Answer with the host name only.';
    expect(b.search(stripAnswerInstruction(q), 3)[0]?.chunk.id).toBe('a');
  });
});

describe('rankSemantic', () => {
  it('re-sorts two concatenated runs, drops below-floor and duplicate ranges, keeps the best N', () => {
    const h = (file: string, score: number, start = 1) => ({ file, start, end: start + 3, score });
    const twoRuns = [h('old1.md', 0.61), h('old2.md', 0.44), h('old3.md', 0.33), h('new1.md', 0.72), h('new2.md', 0.2), h('old1.md', 0.61)];
    expect(rankSemantic(twoRuns, 0.3, 3).map((x) => x.file)).toEqual(['new1.md', 'old1.md', 'old2.md']);
  });
});
