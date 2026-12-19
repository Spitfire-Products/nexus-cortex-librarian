#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-3P6O6V4U.js";
import "./chunk-G7DMNSX2.js";
import "./chunk-AW2PJDLP.js";
import "./chunk-VKTLBHS3.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-7KO66BL4.js";
import "./chunk-3SYJYB7Y.js";
import "./chunk-57OB43PK.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-5N6NSZWG.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-XWAT7PTQ.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
