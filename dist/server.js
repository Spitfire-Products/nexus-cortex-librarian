#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-AZALLBBA.js";
import "./chunk-B6CKDZCG.js";
import "./chunk-OLXVLXZK.js";
import "./chunk-IMRB3M7S.js";
import {
  closeLocalEmbedders
} from "./chunk-WYNREHPJ.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-QQR6TL6P.js";
import "./chunk-5N6NSZWG.js";
import "./chunk-7KO66BL4.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-KMMJQDIJ.js";
import "./chunk-3SYJYB7Y.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => closeLocalEmbedders().catch(() => void 0)).finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
