#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createJlcSmtLoopMcpServer } from './index.js';

async function main() {
  const server = createJlcSmtLoopMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('jlc-smt-loop MCP server error:', err);
  process.exit(1);
});
