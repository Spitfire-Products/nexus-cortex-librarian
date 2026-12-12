#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-JUSRNCCJ.js";
import "./chunk-UTFCECJ4.js";
import "./chunk-AVW75X33.js";
import "./chunk-47MLTDBR.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
