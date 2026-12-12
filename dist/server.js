#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-SBNOJR42.js";
import "./chunk-KFAC2X4M.js";
import "./chunk-TGWSEJIR.js";
import "./chunk-YL3NGBXJ.js";
import "./chunk-QNEDIRYQ.js";
import "./chunk-B3UDNYKL.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
