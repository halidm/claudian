# Claudian

Kanban-style project board for Claude agent teams. Inspired by Atlassian Jira.

Agents interact via MCP tools. Humans monitor via the web dashboard.

## Features

- **Projects, Epics, Tasks** - full hierarchy with types (task, bug, story, spike, subtask)
- **Epic rollups** - epics get a derived status (in progress until all tasks done) plus a color, top-border + tag on member cards, and a dedicated Epics tab to browse epic → task → subtask
- **Kanban workflow** - backlog, todo, in_progress, review, qa, done, cancelled
- **Agent tracking** - apps report which agents are on a task (status, progress, parent/child tree); watch them live in the Agents tab, with stale-agent detection
- **Self-onboarding** - the MCP server's `instructions` and a `claudian_agent_guide` tool teach any connecting agent the check-in protocol with zero per-project wiring
- **MCP server** - 25 tools for agent interaction (create, move, assign, comment, review, report agents)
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
- **Board / Epics / Agents** tabs
- Kanban board with drag-and-drop between columns; epic cards roll up by status
- Epics tab to browse the epic → task → subtask hierarchy
- Agents tab showing each task's live agent tree (status + progress)
- Task detail modal with inline editing, comments, attachments, parent/epic links, and its agent tree
- Filter by project, epic, assignee
- Pending human reviews panel
- Auto-refreshes every 10 seconds

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `CLAUDIAN_DATA_DIR` | `~/.claudian` | Database directory |
| `CLAUDIAN_PORT` | `3737` | Web dashboard port |
| `CLAUDIAN_STALE_MINUTES` | `10` | Minutes without a check-in before an active agent is flagged stale |
