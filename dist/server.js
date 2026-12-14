#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-PJYPGHEL.js";
import "./chunk-3WHOHON7.js";
import "./chunk-TAXDSAKC.js";
import "./chunk-V5ZRTZBF.js";
import "./chunk-SNH344O3.js";
import "./chunk-XLPLZCPL.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
