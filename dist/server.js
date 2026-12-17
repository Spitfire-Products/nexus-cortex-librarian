#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-QW5Y3R4D.js";
import "./chunk-JBMKRRHE.js";
import "./chunk-RCDY5KSX.js";
import "./chunk-PNFRBEQQ.js";
import "./chunk-UI43J6X4.js";
import "./chunk-JP2PHET5.js";
import "./chunk-F662YI2N.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-7B5DQEVH.js";
import "./chunk-5NNZE6JE.js";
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
