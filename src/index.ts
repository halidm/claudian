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
  const server = new McpServer(
    {
      name: "claudian",
      version: "1.0.0",
    },
    {
      instructions: [
        "Claudian is a Jira-style Kanban board for coordinating agent teams.",
        "",
        "ORGANIZE WITH EPICS:",
        "- Before creating tasks for any multi-step feature, initiative, or bug cluster, create an epic with claudian_create_epic and attach every related task to it via the task's epic_key. Epics roll up their status automatically (in progress while any task is active, done only when all tasks are done/cancelled) and group the work visually for humans.",
        "- Keep epics small and themed (one feature/outcome each). Use parent_task_key to nest subtasks under a task so the hierarchy reads epic -> task -> subtask.",
        "- A lone, self-contained task does not need an epic; anything you'd describe as 'part of X' does.",
        "",
        "REPORT AGENT ACTIVITY (call claudian_agent_guide for the full protocol):",
        "- START: when an agent (you or a subagent) begins a task, call claudian_report_agent with a stable agent_id, a name/role, and status 'running'. This makes the agent visible on the board.",
        "- DURING: re-call claudian_report_agent with the SAME task_key + agent_id (idempotent) at each meaningful step and before any long-running operation, refreshing 'progress' and 'status'. Timely, not noisy — for a short task, START + FINISH is enough.",
        "- BLOCKED: use status 'waiting' (needs another agent/decision) or 'error' (failed), put the blocker in 'progress', and hand back to your spawner rather than silently working around it.",
        "- FINISH: report status 'done' (or 'error') with a final 'progress' summary. Reuse the same agent_id throughout.",
        "- When you spawn subagents, give each its own agent_id and set parent_agent_id to the spawning agent's id so the agent tree is captured. Statuses: running, idle, waiting, done, error.",
        "",
        "FLOW: tasks move backlog -> todo -> in_progress -> review -> qa -> done (or cancelled). The orchestrator owns column moves; agents report their agent row, not the board. Flag anything needing a human with claudian_request_human_review.",
      ].join("\n"),
    }
  );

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
