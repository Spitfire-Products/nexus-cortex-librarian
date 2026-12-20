#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-FLKKBNKT.js";
import "./chunk-OYUB77NQ.js";
import "./chunk-R2JSO5SJ.js";
import "./chunk-PKGPM4TZ.js";
import "./chunk-GWO4SI2K.js";
import "./chunk-7KO66BL4.js";
import "./chunk-3SYJYB7Y.js";
import "./chunk-OLXVLXZK.js";
import "./chunk-RRHMZRWC.js";
import "./chunk-5N6NSZWG.js";
import "./chunk-B3UDNYKL.js";
import "./chunk-5BM2ABLE.js";
import "./chunk-KZNICVLK.js";
import "./chunk-KMMJQDIJ.js";

// src/server.ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
var server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  void server.close().finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map
