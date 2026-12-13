#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-Q3T5YYEG.js";
import "./chunk-VNYYJ25F.js";
import "./chunk-EMLNVRPL.js";
import "./chunk-4OPH4HO3.js";
import "./chunk-KDNGX2E7.js";
import "./chunk-XLPLZCPL.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
