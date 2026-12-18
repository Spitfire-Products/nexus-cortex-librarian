#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-7XNGUCML.js";
import "./chunk-J5AMHWZD.js";
import "./chunk-OSSCOUTE.js";
import "./chunk-S6EOPVCB.js";
import "./chunk-OKIXWBGA.js";
import "./chunk-JP2PHET5.js";
import "./chunk-F662YI2N.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-7B5DQEVH.js";
import "./chunk-5ACBXPAH.js";
import "./chunk-7KO66BL4.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-XWAT7PTQ.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
