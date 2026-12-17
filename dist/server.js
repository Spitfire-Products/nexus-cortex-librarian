#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-WRR6KLZG.js";
import "./chunk-RIQO5G3B.js";
import "./chunk-WM5LOA2I.js";
import "./chunk-ZYAVV2BV.js";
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
