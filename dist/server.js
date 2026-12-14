#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-5ROGUJLE.js";
import "./chunk-Z4O2IZJU.js";
import "./chunk-FNKC2MFY.js";
import "./chunk-PKXDLUNF.js";
import "./chunk-XVHLTCIY.js";
import "./chunk-XLPLZCPL.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
