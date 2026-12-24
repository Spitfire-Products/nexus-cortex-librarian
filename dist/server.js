#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-6Z3WZO2J.js";
import "./chunk-DCT5T4MM.js";
import "./chunk-3X6XY3NN.js";
import "./chunk-KHVJBXDH.js";
import {
  closeLocalEmbedders
} from "./chunk-O776MWHL.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-DX5GXZY6.js";
import "./chunk-6AC6YFER.js";
import "./chunk-6L7YXRPE.js";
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
