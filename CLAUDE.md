# Claudian

Kanban-style project board MCP server for Claude agent teams. Inspired by Atlassian Jira.

## Data Model

- **Project** - top-level container with a short key (e.g. PEG, ZDX)
- **Epic** - grouping of related tasks within a project
- **Task** - work item with type, priority, status, assignee, reviewer
  - Types: `task`, `bug`, `story`, `spike`, `subtask`
  - Status columns: `backlog` → `todo` → `in_progress` → `review` → `qa` → `done` | `cancelled`
  - Priority: `critical`, `high`, `medium`, `low`
- **Comments** - threaded discussion on tasks
- **Labels** - arbitrary tags on tasks
- **Architecture Decisions** - recorded on tasks
- **Human Review** - flag tasks needing human review
- **Agents** - agents working on a task, with status/progress and a parent/child tree. Apps report these via `claudian_report_agent`.

## Epic Rollup

Epics show a **derived status** computed from their tasks (the stored open/closed status is separate and manual):
- `in_progress` if any task is started (in_progress/review/qa/done) but not all finished
- `done` only when every task is `done` or `cancelled`
- `todo` if tasks exist but none started; `empty` if no tasks

Epics get a deterministic color (from their key) shown as a top border + tag on member task cards, and as epic cards on the board (placed by derived status) and in the Epics tab.

## Storage

SQLite database at `~/.claudian/claudian.db` (override with `CLAUDIAN_DATA_DIR` env var).

## CLI

```
claudian          Start MCP stdio server (used by .mcp.json)
claudian web      Start web dashboard (default: http://localhost:3737)
claudian help     Show help
```

## Install

```bash
npm install -g claudian
```

## MCP Installation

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

Also add `"mcp__claudian__*"` to `permissions.allow` in `.claude/settings.json`.

## Available Tools (28)

### Projects
- `claudian_create_project` - Create project with key and name. Optional `agent_lifecycle_mode`.
- `claudian_list_projects` - List all projects
- `claudian_set_project_mode` - Set `agent_lifecycle_mode`: `orchestrator_owned` (default; agents report their row only) or `agent_owned` (agents may move their own task)

### Epics
- `claudian_create_epic` - Create epic under a project
- `claudian_list_epics` - List epics for a project
- `claudian_update_epic` - Update epic name/description/status

### Tasks
- `claudian_create_task` - Create task with type, priority, labels, epic, parent task, arch decision
- `claudian_get_task` - Get full task details with comments, labels, subtasks
- `claudian_update_task` - Update task fields
- `claudian_move_task` - Move task to new status column
- `claudian_assign_task` - Assign task to agent/person
- `claudian_request_review` - Request review, moves to review status
- `claudian_request_human_review` - Flag for human review
- `claudian_add_architecture_decision` - Record architecture decision on task
- `claudian_add_comment` - Add comment to task
- `claudian_add_label` / `claudian_remove_label` - Manage task labels

### Agents
- `claudian_agent_guide` - Self-serve onboarding: what Claudian is + the full agent check-in protocol (when/how to report). Call on agent start. Optional `project_key` for board conventions.
- `claudian_report_agent` - Register/update an agent on a task (status, progress, parent for tree). Idempotent on `(task, agent_id)` - reuse to push updates. Optional usage (`tokens`, `tool_uses`, `duration_ms`, `cost`) and linkage (`external_task_id`, `output_ref`). Every call appends to the agent's event timeline.
- `claudian_list_task_agents` - List agents working on a task (flat; `parent_agent_id` links the tree). Each agent includes `idle_minutes`, derived `stale`, usage, and linkage.
- `claudian_agent_events` - Append-only event timeline (status + progress over time) for a task's agents; optional `agent_id` filter.
- `claudian_agents_board` - List a project's tasks that have agents, with each task's agents + status summary + `stale_count` + usage rollup
- `claudian_remove_agent` - Remove an agent from a task
- `claudian_report_project_agent` - Report/update a project-level agent (orchestrator/admin spanning many tasks), not tied to one task. Same contract as `report_agent`.
- `claudian_list_project_agents` - List a project's project-level agents (session/admin roster + tree)

Agent statuses: `running`, `idle`, `waiting`, `blocked`, `done`, `error` (an agent self-reports `blocked` when stuck).

### Board
- `claudian_board` - View kanban board (filter by assignee/epic/status)
- `claudian_my_tasks` - List tasks assigned to a specific agent
- `claudian_pending_reviews` - List all tasks needing human review

## Workflow

1. **Planner** creates tasks via `claudian_create_task` in `backlog`
2. **Admin** moves tasks to `todo` and assigns agents
3. **Agent** picks up task, moves to `in_progress`
4. **Agent** completes work, moves to `review` or requests human review
5. **Reviewer/QA** validates, moves to `qa` or `done`
6. Tasks needing human input get flagged with `claudian_request_human_review`
7. **Agents** working a task report themselves with `claudian_report_agent` (status + progress), reusing their `agent_id` to push updates and setting `parent_agent_id` to form a tree. Watch them live in the web dashboard's **Agents** tab or on the task itself.
