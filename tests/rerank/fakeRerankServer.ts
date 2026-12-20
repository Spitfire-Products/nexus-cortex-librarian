// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// A fake reranker on 127.0.0.1 (port 0, closed by the test that started it): it answers `POST .../rerank` in the Cohere shape, the text-embeddings-inference shape or `{ results: [{ index, score }] }`, with scores the test
// chooses (by the position of the document in the request), sorted best first as the real services do. It records every request and can misbehave. No network beyond loopback, no model.
import http from 'node:http';

export type RerankShape = 'cohere' | 'tei' | 'results-score';
export type RerankMode = 'ok' | 'status500' | 'status401' | 'status429' | 'notjson' | 'short' | 'long' | 'badindex' | 'dupindex' | 'nullscore' | 'slow' | 'empty' | 'noList' | 'huge';
export interface Seen { url: string; method: string; auth: string | undefined; body: Record<string, unknown> }

export class FakeRerankServer {
  mode: RerankMode = 'ok'; shape: RerankShape = 'cohere'; delayMs = 2000;
  /** the score of the i-th document of a request (default: the later the document, the higher the score: the reverse of the fused order) */
  scores: (n: number, body: Record<string, unknown>) => number[] = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1));
  seen: Seen[] = []; private server: http.Server | null = null; port = 0;
  get requests(): number { return this.seen.length; }

  async start(): Promise<this> {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        let body: Record<string, unknown> = {}; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>; } catch { /* kept empty */ }
        this.seen.push({ url: req.url ?? '', method: req.method ?? '', auth: req.headers['authorization'], body });
        if (req.method !== 'POST' || !(req.url ?? '').endsWith('/rerank')) { res.writeHead(404).end('not found'); return; }
        const docs = (Array.isArray(body['documents']) ? body['documents'] : Array.isArray(body['texts']) ? body['texts'] : null) as unknown[] | null;
        if (!docs || typeof body['query'] !== 'string') { res.writeHead(400).end('bad request'); return; }
        if (this.shape === 'cohere' && (typeof body['model'] !== 'string' || body['top_n'] !== docs.length)) { res.writeHead(400).end('bad cohere request'); return; }
        if (this.shape === 'tei' && !Array.isArray(body['texts'])) { res.writeHead(400).end('bad tei request'); return; }
        const answer = (): void => {
          if (this.mode === 'status500') { res.writeHead(500).end('boom'); return; }
          if (this.mode === 'status429') { res.writeHead(429).end('slow down'); return; }
          if (this.mode === 'status401') { res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ message: `bad key ${req.headers['authorization'] ?? ''}` })); return; }
          if (this.mode === 'notjson') { res.writeHead(200, { 'content-type': 'application/json' }).end('<html>not a ranking</html>'); return; }
          if (this.mode === 'huge') { res.writeHead(200, { 'content-type': 'application/json' }).end('[' + ' '.repeat(1_100_000) + ']'); return; }
          if (this.mode === 'noList') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ message: 'ok' })); return; }
          const sc = this.scores(docs.length, body); let rows = sc.map((s, index) => ({ index, s })).sort((a, b) => b.s - a.s);
          if (this.mode === 'short') rows = rows.slice(0, rows.length - 1);
          if (this.mode === 'long') rows = [...rows, { index: 0, s: 0.5 }];
          if (this.mode === 'empty') rows = [];
          if (this.mode === 'badindex') rows = rows.map((r, i) => (i === 0 ? { ...r, index: docs.length + 3 } : r));
          if (this.mode === 'dupindex') rows = rows.map((r, i) => (i === 1 ? { ...r, index: rows[0]!.index } : r));
          const out = (score: unknown): unknown[] => rows.map((r, i) => (this.shape === 'cohere' ? { index: r.index, relevance_score: i === 0 && this.mode === 'nullscore' ? score : r.s } : { index: r.index, score: i === 0 && this.mode === 'nullscore' ? score : r.s }));
          const payload = this.shape === 'tei' ? out(null) : { results: out(null), id: 'fake', meta: { billed_units: { search_units: 1 } } };
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
        };
        if (this.mode === 'slow') setTimeout(answer, this.delayMs); else answer();
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    this.port = (this.server.address() as { port: number }).port; return this;
  }
  get baseUrl(): string { return `http://127.0.0.1:${this.port}`; }
  reset(): void { this.seen = []; }
  async stop(): Promise<void> { const s = this.server; if (!s) return; s.closeAllConnections?.(); await new Promise<void>((r) => s.close(() => r())); this.server = null; }
}
