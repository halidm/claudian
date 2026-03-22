# Claudian

Kanban-style project board for Claude agent teams. Inspired by Atlassian Jira.

Agents interact via MCP tools. Humans monitor via the web dashboard.

## Features

- **Projects, Epics, Tasks** - full hierarchy with types (task, bug, story, spike, subtask)
- **Kanban workflow** - backlog, todo, in_progress, review, qa, done, cancelled
- **MCP server** - 19 tools for agent interaction (create, move, assign, comment, review)
- **Web dashboard** - drag-and-drop board with filters, task detail modal, reviews panel
- **Human review flags** - agents can flag tasks requiring your attention
- **Architecture decisions** - recorded directly on tasks
- **File attachments** - attach any file to tasks (images, PDFs, logs, evidence)
- **SQLite storage** - single portable database at `~/.claudian/claudian.db`

## Install

```bash
npm install -g claudian
```

## CLI

```
claudian          Start MCP stdio server (used by .mcp.json)
claudian web      Start web dashboard (default: http://localhost:3737)
claudian help     Show help
```

## MCP Setup

Add to your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "claudian": {
      "command": "claudian"
    }
  }
}
```

Add `"mcp__claudian__*"` to `permissions.allow` in `.claude/settings.json`.

## Web Dashboard

```bash
claudian web
```

Opens at `http://localhost:3737`. Features:
- Kanban board with drag-and-drop between columns
- Task detail modal with inline editing, comments, attachments
- Filter by project, epic, assignee
- Pending human reviews panel
- Auto-refreshes every 10 seconds

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `CLAUDIAN_DATA_DIR` | `~/.claudian` | Database directory |
| `CLAUDIAN_PORT` | `3737` | Web dashboard port |
