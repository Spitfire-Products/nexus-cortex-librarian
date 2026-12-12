#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-KJTEXMNU.js";
import "./chunk-C4YMCQTZ.js";
import "./chunk-BLOWGZY4.js";
import "./chunk-4YOHSHEH.js";
import "./chunk-2SEP6XPP.js";
import "./chunk-B3UDNYKL.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
