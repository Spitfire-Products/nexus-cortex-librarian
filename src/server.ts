#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// `nexus-librarian` MCP server over stdio, for any MCP host (Claude Code: `claude mcp add nexus-librarian -- nexus-librarian-mcp`; the harness: `cortex mcp add`).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createLibrarianMCP } from './mcp.js';

const server = createLibrarianMCP();
await server.connect(new StdioServerTransport());
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { void server.close().finally(() => process.exit(0)); });
