#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-OJ5VTTW4.js";
import "./chunk-VLEF3DYU.js";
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
