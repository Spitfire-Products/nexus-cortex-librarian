#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-72A7SOTG.js";
import "./chunk-6CXRUQFA.js";
import "./chunk-ANGVZKHT.js";
import "./chunk-MYCOTHX3.js";
import "./chunk-JP2PHET5.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5NNZE6JE.js";
import "./chunk-5BM2ABLE.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
