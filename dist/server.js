#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-MDP2UGLG.js";
import "./chunk-W43IIEEK.js";
import "./chunk-WMNIB5EG.js";
import "./chunk-VLF3M4W6.js";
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
