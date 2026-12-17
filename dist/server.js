#!/usr/bin/env node
import {
  createLibrarianMCP
} from "./chunk-WDONHT4Y.js";
import "./chunk-JL2I2HGO.js";
import "./chunk-V4TDLEMA.js";
import "./chunk-SVHAZDSX.js";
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
