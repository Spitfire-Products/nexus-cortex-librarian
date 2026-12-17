// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A fake OpenAI-compatible /v1/embeddings server on 127.0.0.1 with DETERMINISTIC vectors: a hashed bag of words into `dim` axes, where words declared synonyms share one axis (so a paraphrase that has no
// content word in common with its target still lands next to it). No network beyond loopback, no model. It counts requests and inputs, remembers the Authorization headers it saw, and can misbehave.
import http from 'node:http';

export const SYNONYMS: Record<string, string> = { staff: 'employee', employees: 'employee', muster: 'gather', siren: 'alarm', sirens: 'alarm', evacuate: 'leave', fortnight: 'week', supervisor: 'head' };
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'is', 'are', 'be', 'it', 'as', 'when', 'every', 'must', 'through', 'where', 'should', 'once', 'goes', 'off', 'after', 'what', 'how', 'do', 'does', 'who', 'before', 'your', 'you', 'we', 'my', 'this', 'that', 'beyond', 'needs']);
const fnv = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };
const canonical = (w: string): string => { const x = SYNONYMS[w] ?? w; return x.length > 3 && x.endsWith('s') && !x.endsWith('ss') ? x.slice(0, -1) : x; };

/** The fake's embedding of a text: counts of canonical words per axis (not normalised: the client normalises). `salt` makes two "models" disagree. */
export function fakeVector(text: string, dim: number, salt = ''): number[] {
  const v = new Array<number>(dim).fill(0);
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) { if (w.length < 2 || STOP.has(w)) continue; v[fnv(canonical(w) + '|' + salt) % dim]! += 1; }
  return v;
}

export type FakeMode = 'ok' | 'status500' | 'status429once' | 'slow' | 'status401' | 'notjson' | 'short';

export class FakeEmbeddingServer {
  mode: FakeMode = 'ok'; delayMs = 2000; dim = 512; /** vectors differ per model name */ saltByModel = true;
  requests = 0; inputsSeen = 0; auths: Array<string | undefined> = []; bodies: Array<{ model?: string; input?: string[]; dimensions?: number }> = [];
  private once429 = true; private server: http.Server | null = null; port = 0;

  async start(): Promise<this> {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        this.requests++; this.auths.push(req.headers['authorization']);
        if (req.method !== 'POST' || !(req.url ?? '').endsWith('/embeddings')) { res.writeHead(404).end('not found'); return; }
        let body: { model?: string; input?: string[]; dimensions?: number } = {}; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.writeHead(400).end('bad json'); return; }
        this.bodies.push(body); const inputs = Array.isArray(body.input) ? body.input : []; this.inputsSeen += inputs.length;
        const answer = (): void => {
          if (this.mode === 'status500') { res.writeHead(500).end('boom'); return; }
          if (this.mode === 'status401') { res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: `bad key ${req.headers['authorization'] ?? ''}` } })); return; }
          if (this.mode === 'status429once' && this.once429) { this.once429 = false; res.writeHead(429, { 'retry-after': '0' }).end('slow down'); return; }
          if (this.mode === 'notjson') { res.writeHead(200, { 'content-type': 'application/json' }).end('<html>not an embedding</html>'); return; }
          const dim = body.dimensions ?? this.dim; const salt = this.saltByModel ? String(body.model ?? '') : '';
          const data = inputs.map((t, index) => ({ object: 'embedding', index, embedding: fakeVector(t, dim, salt) }));
          if (this.mode === 'short') data.pop();
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ object: 'list', data, model: body.model, usage: { prompt_tokens: 1, total_tokens: 1 } }));
        };
        if (this.mode === 'slow') setTimeout(answer, this.delayMs); else answer();
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    this.port = (this.server.address() as { port: number }).port; return this;
  }
  get baseUrl(): string { return `http://127.0.0.1:${this.port}/v1`; }
  resetCounters(): void { this.requests = 0; this.inputsSeen = 0; this.auths = []; this.bodies = []; this.once429 = true; }
  async stop(): Promise<void> { const s = this.server; if (!s) return; s.closeAllConnections?.(); await new Promise<void>((r) => s.close(() => r())); this.server = null; }
}
