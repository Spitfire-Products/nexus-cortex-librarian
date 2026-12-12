#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-YQ7BBPU4.js";
import "./chunk-VFBR7PST.js";
import "./chunk-2JCUQEAJ.js";
import "./chunk-WGBHK4HW.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
