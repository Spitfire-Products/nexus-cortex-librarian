#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-5GX4HLUG.js";
import "./chunk-3FXAFYK6.js";
import "./chunk-3MERQNZW.js";
import "./chunk-JU3X4PI3.js";
import "./chunk-UI43J6X4.js";
import "./chunk-JP2PHET5.js";
import "./chunk-F662YI2N.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-7B5DQEVH.js";
import "./chunk-JKRRZYV7.js";
import "./chunk-7KO66BL4.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-APDOIVW2.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
