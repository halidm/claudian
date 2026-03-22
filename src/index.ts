#!/usr/bin/env node

const command = process.argv[2];

if (command === "web") {
  import("./web.js");
} else if (command === "help" || command === "--help" || command === "-h") {
  console.log(`claudian - Kanban board MCP server for Claude agent teams

Usage:
  claudian          Start MCP stdio server (used by .mcp.json)
  claudian web      Start web dashboard (default: http://localhost:3737)

Environment:
  CLAUDIAN_DATA_DIR   Database directory (default: ~/.claudian)
  CLAUDIAN_PORT       Web dashboard port (default: 3737)`);
} else if (!command) {
  startMcp();
} else {
  console.error(`Unknown command: ${command}\nRun 'claudian help' for usage.`);
  process.exit(1);
}

async function startMcp() {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { getDb } = await import("./db.js");
  const { tools } = await import("./tools.js");

  const db = getDb();
  const server = new McpServer({
    name: "claudian",
    version: "1.0.0",
  });

  for (const tool of tools) {
    server.tool(
      tool.name,
      tool.description,
      (tool.schema as any).shape ?? {},
      async (args: any) => {
        try {
          const result = tool.handler(db, args);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        } catch (err: any) {
          return {
            content: [{ type: "text" as const, text: `Error: ${err.message}` }],
            isError: true,
          };
        }
      }
    );
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
