#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-XNS55QA3.js";
import "./chunk-ICTR2XX2.js";
import "./chunk-PMJTPN5S.js";
import "./chunk-UOJRKZ3R.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
