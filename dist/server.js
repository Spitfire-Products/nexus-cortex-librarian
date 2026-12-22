#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-2BQNNE5W.js";
import "./chunk-MHZ4NTDH.js";
import "./chunk-OLXVLXZK.js";
import "./chunk-I5YD6COD.js";
import {
  closeLocalEmbedders
} from "./chunk-UGT7ZDEM.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-WDWIPNK7.js";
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
