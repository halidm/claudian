import { z } from "zod";
import type Database from "better-sqlite3";
import { nextTaskKey, uuid } from "./db.js";

// --- Schemas ---

const LIFECYCLE_MODES = ["orchestrator_owned", "agent_owned"] as const;

const CreateProjectSchema = z.object({
  key: z.string().describe("Short uppercase key, e.g. PEG, ZDX"),
  name: z.string().describe("Project name"),
  description: z.string().optional().describe("Project description"),
  agent_lifecycle_mode: z.enum(LIFECYCLE_MODES).optional().describe("Who owns board-column moves: 'orchestrator_owned' (default; agents report their row only) or 'agent_owned' (agents may move their own task)"),
});

const SetProjectModeSchema = z.object({
  project_key: z.string(),
  agent_lifecycle_mode: z.enum(LIFECYCLE_MODES).describe("'orchestrator_owned' or 'agent_owned'"),
});

const CreateEpicSchema = z.object({
  project_key: z.string().describe("Project key"),
  name: z.string().describe("Epic name"),
  description: z.string().optional(),
});

const CreateTaskSchema = z.object({
  project_key: z.string().describe("Project key"),
  title: z.string(),
  description: z.string().optional(),
  type: z.enum(["task", "bug", "story", "spike", "subtask"]).default("task"),
  priority: z.enum(["critical", "high", "medium", "low"]).default("medium"),
  epic_key: z.string().optional().describe("Epic key (e.g. PEG-1) to group this task under. Set this for any task that is part of a larger feature or initiative."),
  assignee: z.string().optional(),
  labels: z.array(z.string()).optional(),
  parent_task_key: z.string().optional().describe("Parent task key for subtasks"),
  architecture_decision: z.string().optional(),
  requires_human_review: z.boolean().default(false),
  human_review_note: z.string().optional(),
});

const MoveTaskSchema = z.object({
  task_key: z.string().describe("Task key, e.g. PEG-12"),
  status: z.enum(["backlog", "todo", "in_progress", "review", "qa", "done", "cancelled"]),
});

const AssignTaskSchema = z.object({
  task_key: z.string(),
  assignee: z.string().describe("Agent or person name"),
});

const RequestReviewSchema = z.object({
  task_key: z.string(),
  reviewer: z.string().describe("Reviewer name"),
  note: z.string().optional().describe("Review context"),
});

const RequestHumanReviewSchema = z.object({
  task_key: z.string(),
  note: z.string().describe("What the human should review"),
});

const AddCommentSchema = z.object({
  task_key: z.string(),
  author: z.string(),
  body: z.string(),
});

const AddArchDecisionSchema = z.object({
  task_key: z.string(),
  decision: z.string().describe("Architecture decision text"),
});

const ListBoardSchema = z.object({
  project_key: z.string(),
  assignee: z.string().optional(),
  epic_key: z.string().optional(),
  status: z.enum(["backlog", "todo", "in_progress", "review", "qa", "done", "cancelled"]).optional(),
});

const GetTaskSchema = z.object({
  task_key: z.string(),
});

const UpdateTaskSchema = z.object({
  task_key: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  type: z.enum(["task", "bug", "story", "spike", "subtask"]).optional(),
  priority: z.enum(["critical", "high", "medium", "low"]).optional(),
  epic_key: z.string().nullable().optional(),
  labels: z.array(z.string()).optional(),
  architecture_decision: z.string().optional(),
});

const ListProjectsSchema = z.object({});

const ListEpicsSchema = z.object({
  project_key: z.string(),
});

const UpdateEpicSchema = z.object({
  epic_key: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(["open", "closed"]).optional(),
});

const AddLabelSchema = z.object({
  task_key: z.string(),
  label: z.string(),
});

const RemoveLabelSchema = z.object({
  task_key: z.string(),
  label: z.string(),
});

const ReportAgentSchema = z.object({
  task_key: z.string().describe("Task the agent is working on, e.g. PEG-12"),
  agent_id: z.string().describe("Stable id for this agent, unique within the task (your own id is fine). Reuse it to send progress updates."),
  name: z.string().optional().describe("Display name for the agent"),
  role: z.string().optional().describe("Agent role, e.g. orchestrator, coder, reviewer"),
  status: z.enum(["running", "idle", "waiting", "blocked", "done", "error"]).optional().describe("Current agent status. Use 'blocked' to signal you are stuck and need a human or another agent."),
  progress: z.string().optional().describe("Freeform current activity / latest progress update"),
  model: z.string().optional().describe("Model the agent is running, e.g. claude-opus-4-8"),
  parent_agent_id: z.string().optional().describe("agent_id of the parent agent that spawned this one (omit for root agents)"),
  tokens: z.number().optional().describe("Cumulative tokens used by this agent so far"),
  tool_uses: z.number().optional().describe("Cumulative tool calls made by this agent so far"),
  duration_ms: z.number().optional().describe("Cumulative wall-clock duration of this agent in milliseconds"),
  cost: z.number().optional().describe("Cumulative cost of this agent so far (your currency unit)"),
  external_task_id: z.string().optional().describe("The spawning harness's own task/run id, for cross-referencing"),
  output_ref: z.string().optional().describe("Path or URL to this agent's live transcript/log, for deep-linking"),
});

const ListTaskAgentsSchema = z.object({
  task_key: z.string(),
});

const AgentsBoardSchema = z.object({
  project_key: z.string(),
});

const RemoveAgentSchema = z.object({
  task_key: z.string(),
  agent_id: z.string(),
});

const AgentGuideSchema = z.object({
  project_key: z.string().optional().describe("Optional project key, to include project-specific conventions"),
});

const AgentEventsSchema = z.object({
  task_key: z.string(),
  agent_id: z.string().optional().describe("Limit the timeline to one agent; omit for all agents on the task"),
  limit: z.number().optional().describe("Max events to return, newest first (default 100)"),
});

const ReportProjectAgentSchema = z.object({
  project_key: z.string().describe("Project the agent belongs to"),
  agent_id: z.string().describe("Stable id for this agent, unique within the project. Reuse it to send updates."),
  name: z.string().optional(),
  role: z.string().optional().describe("e.g. orchestrator, admin, planner"),
  status: z.enum(["running", "idle", "waiting", "blocked", "done", "error"]).optional(),
  progress: z.string().optional(),
  model: z.string().optional(),
  parent_agent_id: z.string().optional().describe("agent_id of the parent project-level agent (omit for the root)"),
  tokens: z.number().optional(),
  tool_uses: z.number().optional(),
  duration_ms: z.number().optional(),
  cost: z.number().optional(),
  external_task_id: z.string().optional(),
  output_ref: z.string().optional(),
});

const ListProjectAgentsSchema = z.object({
  project_key: z.string(),
});

// --- Helpers ---

function getProject(db: Database.Database, key: string) {
  const p = db.prepare("SELECT * FROM projects WHERE key = ?").get(key.toUpperCase());
  if (!p) throw new Error(`Project '${key}' not found`);
  return p as any;
}

function getEpic(db: Database.Database, key: string) {
  const e = db.prepare("SELECT * FROM epics WHERE key = ?").get(key.toUpperCase());
  if (!e) throw new Error(`Epic '${key}' not found`);
  return e as any;
}

function getTask(db: Database.Database, key: string) {
  const t = db.prepare("SELECT * FROM tasks WHERE key = ?").get(key.toUpperCase());
  if (!t) throw new Error(`Task '${key}' not found`);
  return t as any;
}

// An agent is "stale" when it hasn't checked in for a while and isn't finished —
// derived from updated_at (which report_agent refreshes on every call), no extra column.
const STALE_MINUTES = parseInt(process.env.CLAUDIAN_STALE_MINUTES || "10", 10);

const AGENT_SELECT = `id, agent_id, parent_agent_id, name, role, status, progress, model,
  tokens, tool_uses, duration_ms, cost, external_task_id, output_ref, created_at, updated_at,
  CAST((julianday('now') - julianday(updated_at)) * 1440 AS INTEGER) AS idle_minutes`;

function markStale(agents: any[]) {
  return agents.map((a) => ({
    ...a,
    stale: a.status !== "done" && a.status !== "error" && (a.idle_minutes ?? 0) >= STALE_MINUTES,
  }));
}

// Append a point to an agent's event timeline and cap it at the most recent 200.
function recordAgentEvent(db: Database.Database, agentRowId: string, status: string | null, progress: string | null) {
  db.prepare("INSERT INTO agent_events (id, agent_row_id, status, progress) VALUES (?, ?, ?, ?)").run(uuid(), agentRowId, status ?? null, progress ?? null);
  db.prepare(`
    DELETE FROM agent_events
    WHERE agent_row_id = ?
      AND id NOT IN (SELECT id FROM agent_events WHERE agent_row_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200)
  `).run(agentRowId, agentRowId);
}

// Derive an epic's display status + progress from its task counts.
// empty (no tasks) | todo (none started) | in_progress (some started) | done (all done/cancelled)
function epicRollup(counts: { total: number; finished: number; started: number }) {
  const total = counts.total || 0;
  const finished = counts.finished || 0;
  const started = counts.started || 0;
  let derived_status: string;
  if (total === 0) derived_status = "empty";
  else if (finished === total) derived_status = "done";
  else if (started > 0) derived_status = "in_progress";
  else derived_status = "todo";
  return { derived_status, progress: total ? finished / total : 0 };
}

// --- Tool definitions ---

export interface ToolDef {
  name: string;
  description: string;
  schema: z.ZodType<any>;
  handler: (db: Database.Database, args: any) => any;
}

export const tools: ToolDef[] = [
  // --- Projects ---
  {
    name: "claudian_create_project",
    description: "Create a new project. Provide a short uppercase key (e.g. PEG) and a name.",
    schema: CreateProjectSchema,
    handler(db, args) {
      const { key, name, description, agent_lifecycle_mode } = CreateProjectSchema.parse(args);
      const id = uuid();
      const upperKey = key.toUpperCase();
      const mode = agent_lifecycle_mode ?? "orchestrator_owned";
      db.prepare("INSERT INTO projects (id, key, name, description, agent_lifecycle_mode) VALUES (?, ?, ?, ?, ?)").run(id, upperKey, name, description ?? null, mode);
      return { id, key: upperKey, name, description, agent_lifecycle_mode: mode };
    },
  },
  {
    name: "claudian_list_projects",
    description: "List all projects.",
    schema: ListProjectsSchema,
    handler(db) {
      return db.prepare("SELECT * FROM projects ORDER BY created_at").all();
    },
  },
  {
    name: "claudian_set_project_mode",
    description: "Set a project's agent lifecycle mode: 'orchestrator_owned' (agents report their agent row only; the orchestrator owns board-column moves) or 'agent_owned' (agents may move their own task through the columns). Reflected in claudian_agent_guide so agents behave consistently.",
    schema: SetProjectModeSchema,
    handler(db, args) {
      const { project_key, agent_lifecycle_mode } = SetProjectModeSchema.parse(args);
      const project = getProject(db, project_key);
      db.prepare("UPDATE projects SET agent_lifecycle_mode = ?, updated_at = datetime('now') WHERE id = ?").run(agent_lifecycle_mode, project.id);
      return { key: project.key, agent_lifecycle_mode };
    },
  },

  // --- Epics ---
  {
    name: "claudian_create_epic",
    description: "Create an epic to group related tasks under a project. Use this FIRST for any multi-step feature, initiative, or bug cluster, then attach tasks with the returned epic key (e.g. PEG-1) via each task's epic_key. Epics roll up status from their tasks and make the work visible as a unit. Keep each epic small and themed around one outcome.",
    schema: CreateEpicSchema,
    handler(db, args) {
      const { project_key, name, description } = CreateEpicSchema.parse(args);
      const project = getProject(db, project_key);
      const id = uuid();
      const key = nextTaskKey(db, project.id);
      db.prepare("INSERT INTO epics (id, project_id, key, name, description) VALUES (?, ?, ?, ?, ?)").run(id, project.id, key, name, description ?? null);
      return { id, key, name, description, status: "open" };
    },
  },
  {
    name: "claudian_list_epics",
    description: "List epics for a project with a rolled-up status derived from their tasks (in_progress if any task is started, done only when all tasks are done/cancelled) and a progress fraction.",
    schema: ListEpicsSchema,
    handler(db, args) {
      const { project_key } = ListEpicsSchema.parse(args);
      const project = getProject(db, project_key);
      const rows = db.prepare(`
        SELECT e.*,
          COUNT(t.id) AS total,
          SUM(CASE WHEN t.status IN ('done', 'cancelled') THEN 1 ELSE 0 END) AS finished,
          SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) AS done_count,
          SUM(CASE WHEN t.status IN ('in_progress', 'review', 'qa', 'done') THEN 1 ELSE 0 END) AS started
        FROM epics e LEFT JOIN tasks t ON t.epic_id = e.id
        WHERE e.project_id = ?
        GROUP BY e.id
        ORDER BY e.created_at
      `).all(project.id) as any[];
      return rows.map((r) => ({ ...r, ...epicRollup(r) }));
    },
  },
  {
    name: "claudian_update_epic",
    description: "Update an epic's name, description, or status (open/closed).",
    schema: UpdateEpicSchema,
    handler(db, args) {
      const { epic_key, ...updates } = UpdateEpicSchema.parse(args);
      const epic = getEpic(db, epic_key);
      const sets: string[] = ["updated_at = datetime('now')"];
      const vals: any[] = [];
      if (updates.name !== undefined) { sets.push("name = ?"); vals.push(updates.name); }
      if (updates.description !== undefined) { sets.push("description = ?"); vals.push(updates.description); }
      if (updates.status !== undefined) { sets.push("status = ?"); vals.push(updates.status); }
      vals.push(epic.id);
      db.prepare(`UPDATE epics SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
      return { ...epic, ...updates };
    },
  },

  // --- Tasks ---
  {
    name: "claudian_create_task",
    description: "Create a new task (task, bug, story, spike, subtask) in a project. Strongly prefer attaching it to an epic via epic_key whenever it is part of a larger feature or initiative (create the epic first with claudian_create_epic) so work stays organized and rolls up. Use parent_task_key to nest a subtask under a task. Optionally set assignee, labels, architecture decision, or flag for human review.",
    schema: CreateTaskSchema,
    handler(db, args) {
      const parsed = CreateTaskSchema.parse(args);
      const project = getProject(db, parsed.project_key);
      const id = uuid();
      const key = nextTaskKey(db, project.id);
      let epicId: string | null = null;
      if (parsed.epic_key) {
        epicId = getEpic(db, parsed.epic_key).id;
      }
      let parentId: string | null = null;
      if (parsed.parent_task_key) {
        parentId = getTask(db, parsed.parent_task_key).id;
      }
      db.prepare(`
        INSERT INTO tasks (id, project_id, epic_id, key, title, description, type, priority, assignee, parent_task_id, architecture_decision, requires_human_review, human_review_note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, project.id, epicId, key, parsed.title, parsed.description ?? null,
        parsed.type, parsed.priority, parsed.assignee ?? null, parentId,
        parsed.architecture_decision ?? null, parsed.requires_human_review ? 1 : 0,
        parsed.human_review_note ?? null
      );
      if (parsed.labels?.length) {
        const insert = db.prepare("INSERT OR IGNORE INTO task_labels (task_id, label) VALUES (?, ?)");
        for (const label of parsed.labels) {
          insert.run(id, label);
        }
      }
      return { id, key, title: parsed.title, type: parsed.type, status: "backlog", priority: parsed.priority, assignee: parsed.assignee };
    },
  },
  {
    name: "claudian_get_task",
    description: "Get full task details including comments and labels.",
    schema: GetTaskSchema,
    handler(db, args) {
      const { task_key } = GetTaskSchema.parse(args);
      const task = getTask(db, task_key);
      const comments = db.prepare("SELECT * FROM task_comments WHERE task_id = ? ORDER BY created_at").all(task.id);
      const labels = db.prepare("SELECT label FROM task_labels WHERE task_id = ?").all(task.id).map((r: any) => r.label);
      const subtasks = db.prepare("SELECT key, title, status, assignee FROM tasks WHERE parent_task_id = ? ORDER BY created_at").all(task.id);
      const attachments = db.prepare("SELECT id, filename, original_name, mime_type, size, uploaded_by, created_at FROM task_attachments WHERE task_id = ? ORDER BY created_at").all(task.id);
      const agents = markStale(db.prepare(`SELECT ${AGENT_SELECT} FROM task_agents WHERE task_id = ? ORDER BY created_at`).all(task.id) as any[]);
      const epic = task.epic_id ? db.prepare("SELECT key, name FROM epics WHERE id = ?").get(task.epic_id) as any : null;
      const parent = task.parent_task_id ? db.prepare("SELECT key FROM tasks WHERE id = ?").get(task.parent_task_id) as any : null;
      return {
        ...task,
        epic_key: epic?.key ?? null,
        epic_name: epic?.name ?? null,
        parent_task_key: parent?.key ?? null,
        comments, labels, subtasks, attachments, agents,
      };
    },
  },
  {
    name: "claudian_update_task",
    description: "Update task fields (title, description, type, priority, epic, labels, architecture decision).",
    schema: UpdateTaskSchema,
    handler(db, args) {
      const { task_key, labels, epic_key, ...updates } = UpdateTaskSchema.parse(args);
      const task = getTask(db, task_key);
      const sets: string[] = ["updated_at = datetime('now')"];
      const vals: any[] = [];
      if (updates.title !== undefined) { sets.push("title = ?"); vals.push(updates.title); }
      if (updates.description !== undefined) { sets.push("description = ?"); vals.push(updates.description); }
      if (updates.type !== undefined) { sets.push("type = ?"); vals.push(updates.type); }
      if (updates.priority !== undefined) { sets.push("priority = ?"); vals.push(updates.priority); }
      if (updates.architecture_decision !== undefined) { sets.push("architecture_decision = ?"); vals.push(updates.architecture_decision); }
      if (epic_key !== undefined) {
        if (epic_key === null) {
          sets.push("epic_id = NULL");
        } else {
          sets.push("epic_id = ?");
          vals.push(getEpic(db, epic_key).id);
        }
      }
      vals.push(task.id);
      db.prepare(`UPDATE tasks SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
      if (labels !== undefined) {
        db.prepare("DELETE FROM task_labels WHERE task_id = ?").run(task.id);
        const insert = db.prepare("INSERT INTO task_labels (task_id, label) VALUES (?, ?)");
        for (const label of labels) {
          insert.run(task.id, label);
        }
      }
      return { key: task.key, updated: true };
    },
  },
  {
    name: "claudian_move_task",
    description: "Move a task to a new status column on the board: backlog, todo, in_progress, review, qa, done, cancelled.",
    schema: MoveTaskSchema,
    handler(db, args) {
      const { task_key, status } = MoveTaskSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, task.id);
      return { key: task.key, previous_status: task.status, new_status: status };
    },
  },
  {
    name: "claudian_assign_task",
    description: "Assign a task to an agent or person.",
    schema: AssignTaskSchema,
    handler(db, args) {
      const { task_key, assignee } = AssignTaskSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("UPDATE tasks SET assignee = ?, updated_at = datetime('now') WHERE id = ?").run(assignee, task.id);
      return { key: task.key, assignee };
    },
  },
  {
    name: "claudian_request_review",
    description: "Request a review from a specific reviewer on a task. Moves task to 'review' status.",
    schema: RequestReviewSchema,
    handler(db, args) {
      const { task_key, reviewer, note } = RequestReviewSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("UPDATE tasks SET reviewer = ?, status = 'review', updated_at = datetime('now') WHERE id = ?").run(reviewer, task.id);
      if (note) {
        const commentId = uuid();
        db.prepare("INSERT INTO task_comments (id, task_id, author, body) VALUES (?, ?, ?, ?)").run(commentId, task.id, "system", `Review requested from ${reviewer}: ${note}`);
      }
      return { key: task.key, reviewer, status: "review" };
    },
  },
  {
    name: "claudian_request_human_review",
    description: "Flag a task as requiring human review. Adds a note explaining what needs review.",
    schema: RequestHumanReviewSchema,
    handler(db, args) {
      const { task_key, note } = RequestHumanReviewSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("UPDATE tasks SET requires_human_review = 1, human_review_note = ?, status = 'review', updated_at = datetime('now') WHERE id = ?").run(note, task.id);
      const commentId = uuid();
      db.prepare("INSERT INTO task_comments (id, task_id, author, body) VALUES (?, ?, ?, ?)").run(commentId, task.id, "system", `HUMAN REVIEW REQUIRED: ${note}`);
      return { key: task.key, requires_human_review: true, note };
    },
  },
  {
    name: "claudian_add_architecture_decision",
    description: "Add or update an architecture decision on a task.",
    schema: AddArchDecisionSchema,
    handler(db, args) {
      const { task_key, decision } = AddArchDecisionSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("UPDATE tasks SET architecture_decision = ?, updated_at = datetime('now') WHERE id = ?").run(decision, task.id);
      const commentId = uuid();
      db.prepare("INSERT INTO task_comments (id, task_id, author, body) VALUES (?, ?, ?, ?)").run(commentId, task.id, "system", `Architecture Decision: ${decision}`);
      return { key: task.key, architecture_decision: decision };
    },
  },
  {
    name: "claudian_add_comment",
    description: "Add a comment to a task.",
    schema: AddCommentSchema,
    handler(db, args) {
      const { task_key, author, body } = AddCommentSchema.parse(args);
      const task = getTask(db, task_key);
      const id = uuid();
      db.prepare("INSERT INTO task_comments (id, task_id, author, body) VALUES (?, ?, ?, ?)").run(id, task.id, author, body);
      return { id, task_key, author, body };
    },
  },
  {
    name: "claudian_add_label",
    description: "Add a label to a task.",
    schema: AddLabelSchema,
    handler(db, args) {
      const { task_key, label } = AddLabelSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("INSERT OR IGNORE INTO task_labels (task_id, label) VALUES (?, ?)").run(task.id, label);
      return { key: task.key, label, added: true };
    },
  },
  {
    name: "claudian_remove_label",
    description: "Remove a label from a task.",
    schema: RemoveLabelSchema,
    handler(db, args) {
      const { task_key, label } = RemoveLabelSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("DELETE FROM task_labels WHERE task_id = ? AND label = ?").run(task.id, label);
      return { key: task.key, label, removed: true };
    },
  },

  // --- Board ---
  {
    name: "claudian_board",
    description: "View the Kanban board for a project. Optionally filter by assignee, epic, or status. Shows tasks grouped by status columns.",
    schema: ListBoardSchema,
    handler(db, args) {
      const { project_key, assignee, epic_key, status } = ListBoardSchema.parse(args);
      const project = getProject(db, project_key);
      let sql = `SELECT t.key, t.title, t.type, t.status, t.priority, t.assignee, t.reviewer, t.requires_human_review,
                        e.key as epic_key, e.name as epic_name,
                        (SELECT COUNT(*) FROM task_agents a WHERE a.task_id = t.id) as agent_count
                 FROM tasks t LEFT JOIN epics e ON t.epic_id = e.id
                 WHERE t.project_id = ?`;
      const params: any[] = [project.id];
      if (assignee) { sql += " AND t.assignee = ?"; params.push(assignee); }
      if (epic_key) {
        const epic = getEpic(db, epic_key);
        sql += " AND t.epic_id = ?";
        params.push(epic.id);
      }
      if (status) { sql += " AND t.status = ?"; params.push(status); }
      sql += " ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END, t.created_at";
      const tasks = db.prepare(sql).all(...params) as any[];

      const columns = ["backlog", "todo", "in_progress", "review", "qa", "done", "cancelled"];
      const board: Record<string, any[]> = {};
      for (const col of columns) {
        board[col] = tasks.filter((t) => t.status === col);
      }
      const summary = {
        project: project.name,
        project_key: project.key,
        total: tasks.length,
        needs_human_review: tasks.filter((t) => t.requires_human_review).length,
      };
      return { summary, board };
    },
  },
  {
    name: "claudian_my_tasks",
    description: "List all tasks assigned to a specific agent/person across all projects.",
    schema: z.object({ assignee: z.string() }),
    handler(db, args) {
      const { assignee } = z.object({ assignee: z.string() }).parse(args);
      return db.prepare(`
        SELECT t.key, t.title, t.type, t.status, t.priority, p.key as project_key, e.key as epic_key
        FROM tasks t
        JOIN projects p ON t.project_id = p.id
        LEFT JOIN epics e ON t.epic_id = e.id
        WHERE t.assignee = ?
        ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END
      `).all(assignee);
    },
  },
  {
    name: "claudian_pending_reviews",
    description: "List all tasks requiring human review across all projects.",
    schema: z.object({}),
    handler(db) {
      return db.prepare(`
        SELECT t.key, t.title, t.status, t.assignee, t.human_review_note, p.key as project_key
        FROM tasks t JOIN projects p ON t.project_id = p.id
        WHERE t.requires_human_review = 1 AND t.status != 'done' AND t.status != 'cancelled'
        ORDER BY t.created_at
      `).all();
    },
  },

  // --- Agents ---
  {
    name: "claudian_agent_guide",
    description: "Read this when you start working inside a Claudian-tracked project. Returns what Claudian is (from an agent's point of view) and the full agent check-in protocol: when and how to report your lifecycle, progress, and sub-agent tree via claudian_report_agent. Safe and cheap to call on every agent start. Pass project_key for project-specific board conventions.",
    schema: AgentGuideSchema,
    handler(db, args) {
      const { project_key } = AgentGuideSchema.parse(args);
      let project: any = null;
      if (project_key) {
        try { project = getProject(db, project_key); } catch { project = null; }
      }
      const mode = project?.agent_lifecycle_mode ?? "orchestrator_owned";
      const board_columns = mode === "agent_owned"
        ? "This project is agent_owned: you may move YOUR OWN task through the board columns (todo -> in_progress -> review) with claudian_move_task as you work, in addition to reporting your agent row. Don't move tasks that aren't yours."
        : "This project is orchestrator_owned: the orchestrator/admin that spawned you owns task column moves (backlog -> todo -> in_progress -> review -> qa -> done). You report your AGENT ROW only via claudian_report_agent — do not call claudian_move_task unless you ARE the orchestrator. Agent rows ('who is working, how is it going') and task columns ('board lifecycle') are separate planes.";
      return {
        claudian:
          "Claudian is the shared Kanban board and live agent registry your humans watch. Reporting yourself makes your progress, status, and place in the agent tree visible on the board in real time.",
        you_are:
          "Your orchestrator gives you three dynamic values at spawn: your task_key, your own agent_id (stable, reuse it on every call), and your parent_agent_id (the agent that spawned you; omit if you are a root agent).",
        protocol: [
          "START  -> claudian_report_agent(task_key, agent_id, name=<your role>, parent_agent_id, status='running', progress='<what you are starting>')",
          "DURING -> re-call claudian_report_agent with the SAME agent_id (idempotent) at each meaningful checkpoint and BEFORE any long-running operation; refresh progress + status. Timely, not noisy: major steps only.",
          "BLOCKED -> status='waiting' (needs another agent / a decision / a stop-condition) or 'error' (failed). Put the blocker in 'progress', then hand back to your spawner. Do NOT silently work around a stop-condition.",
          "FINISH -> status='done' (or 'error'), progress='<final summary>'.",
          "Always reuse the SAME agent_id on every call so updates land on one row.",
        ],
        short_task_note:
          "Calibrate to the work: for a short, self-contained task a START and a FINISH report are enough — don't force mid-task chatter. For long or multi-step work, check in at each major step so a watching human (and staleness detection) can see you're alive.",
        statuses: ["running", "idle", "waiting", "blocked", "done", "error"],
        board_columns,
        agent_lifecycle_mode: mode,
        project: project ? { key: project.key, name: project.name } : null,
      };
    },
  },
  {
    name: "claudian_report_agent",
    description: "Report or update an agent working on a task so humans can watch progress live. Call it (1) when an agent STARTS work (status 'running'), (2) as work advances — re-call with the same task_key + agent_id to refresh the 'progress' note and 'status' (major steps; for a short task start+finish is enough), and (3) when it FINISHES ('done') or FAILS ('error'). Idempotent: same task_key + agent_id updates the existing agent. Set parent_agent_id to the spawning agent's agent_id to build the sub-agent tree. Status: running, idle, waiting, done, error. New here? Call claudian_agent_guide first for the full protocol.",
    schema: ReportAgentSchema,
    handler(db, args) {
      const parsed = ReportAgentSchema.parse(args);
      const task = getTask(db, parsed.task_key);
      const existing = db.prepare("SELECT * FROM task_agents WHERE task_id = ? AND agent_id = ?").get(task.id, parsed.agent_id) as any;
      // Columns the caller can set/refresh on either insert or update.
      const optional: Record<string, any> = {
        name: parsed.name, role: parsed.role, status: parsed.status, progress: parsed.progress,
        model: parsed.model, parent_agent_id: parsed.parent_agent_id, tokens: parsed.tokens,
        tool_uses: parsed.tool_uses, duration_ms: parsed.duration_ms, cost: parsed.cost,
        external_task_id: parsed.external_task_id, output_ref: parsed.output_ref,
      };
      let rowId: string;
      let result: any;
      if (existing) {
        rowId = existing.id;
        const sets: string[] = ["updated_at = datetime('now')"];
        const vals: any[] = [];
        for (const [col, val] of Object.entries(optional)) {
          if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
        }
        vals.push(existing.id);
        db.prepare(`UPDATE task_agents SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
        result = { task_key: task.key, agent_id: parsed.agent_id, updated: true };
      } else {
        rowId = uuid();
        db.prepare(`
          INSERT INTO task_agents (id, task_id, agent_id, parent_agent_id, name, role, status, progress, model, tokens, tool_uses, duration_ms, cost, external_task_id, output_ref)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          rowId, task.id, parsed.agent_id, parsed.parent_agent_id ?? null,
          parsed.name ?? parsed.agent_id, parsed.role ?? null,
          parsed.status ?? "running", parsed.progress ?? null, parsed.model ?? null,
          parsed.tokens ?? null, parsed.tool_uses ?? null, parsed.duration_ms ?? null,
          parsed.cost ?? null, parsed.external_task_id ?? null, parsed.output_ref ?? null
        );
        result = { task_key: task.key, agent_id: parsed.agent_id, created: true };
      }
      // Append to the agent's timeline (effective status, plus this call's progress note).
      recordAgentEvent(db, rowId, parsed.status ?? existing?.status ?? "running", parsed.progress ?? existing?.progress ?? null);
      return result;
    },
  },
  {
    name: "claudian_list_task_agents",
    description: "List all agents working on a task (flat list; parent_agent_id links them into a tree). Each agent includes idle_minutes, a derived 'stale' flag, and any reported usage (tokens, tool_uses, duration_ms, cost) and linkage (external_task_id, output_ref).",
    schema: ListTaskAgentsSchema,
    handler(db, args) {
      const { task_key } = ListTaskAgentsSchema.parse(args);
      const task = getTask(db, task_key);
      return markStale(db.prepare(`SELECT ${AGENT_SELECT} FROM task_agents WHERE task_id = ? ORDER BY created_at`).all(task.id) as any[]);
    },
  },
  {
    name: "claudian_agent_events",
    description: "Get the append-only event timeline (status + progress over time) for agents on a task — useful for seeing what an agent actually did, in order. Optionally filter to one agent_id. Newest first.",
    schema: AgentEventsSchema,
    handler(db, args) {
      const { task_key, agent_id, limit } = AgentEventsSchema.parse(args);
      const task = getTask(db, task_key);
      let sql = `SELECT ev.id, a.agent_id, a.name, ev.status, ev.progress, ev.created_at
                 FROM agent_events ev JOIN task_agents a ON ev.agent_row_id = a.id
                 WHERE a.task_id = ?`;
      const params: any[] = [task.id];
      if (agent_id) { sql += " AND a.agent_id = ?"; params.push(agent_id); }
      sql += " ORDER BY ev.created_at DESC, ev.rowid DESC LIMIT ?";
      params.push(limit ?? 100);
      return db.prepare(sql).all(...params);
    },
  },
  {
    name: "claudian_agents_board",
    description: "List every task in a project that has agents working on it, each with its agents, a status summary, a stale_count, and a usage rollup (summed tokens/tool_uses/duration_ms/cost). Powers the Agents view.",
    schema: AgentsBoardSchema,
    handler(db, args) {
      const { project_key } = AgentsBoardSchema.parse(args);
      const project = getProject(db, project_key);
      const tasks = db.prepare(`
        SELECT DISTINCT t.id, t.key, t.title, t.status, t.assignee, e.key as epic_key
        FROM tasks t
        JOIN task_agents a ON a.task_id = t.id
        LEFT JOIN epics e ON t.epic_id = e.id
        WHERE t.project_id = ?
        ORDER BY t.updated_at DESC
      `).all(project.id) as any[];
      const getAgents = db.prepare(`SELECT ${AGENT_SELECT} FROM task_agents WHERE task_id = ? ORDER BY created_at`);
      const result = tasks.map((t) => {
        const agents = markStale(getAgents.all(t.id) as any[]);
        const summary: Record<string, number> = {};
        for (const a of agents) summary[a.status] = (summary[a.status] || 0) + 1;
        const stale_count = agents.filter((a) => a.stale).length;
        const usage = agents.reduce(
          (u, a) => ({
            tokens: u.tokens + (a.tokens || 0),
            tool_uses: u.tool_uses + (a.tool_uses || 0),
            duration_ms: u.duration_ms + (a.duration_ms || 0),
            cost: u.cost + (a.cost || 0),
          }),
          { tokens: 0, tool_uses: 0, duration_ms: 0, cost: 0 }
        );
        const { id, ...rest } = t;
        return { ...rest, agents, agent_count: agents.length, stale_count, status_summary: summary, usage };
      });
      return { project_key: project.key, project: project.name, tasks: result };
    },
  },
  {
    name: "claudian_remove_agent",
    description: "Remove an agent from a task (e.g. when it is fully decommissioned).",
    schema: RemoveAgentSchema,
    handler(db, args) {
      const { task_key, agent_id } = RemoveAgentSchema.parse(args);
      const task = getTask(db, task_key);
      db.prepare("DELETE FROM task_agents WHERE task_id = ? AND agent_id = ?").run(task.id, agent_id);
      return { task_key: task.key, agent_id, removed: true };
    },
  },
  {
    name: "claudian_report_project_agent",
    description: "Report or update a PROJECT-LEVEL agent — an orchestrator/admin or any agent that spans many tasks rather than a single one. Same idempotent contract as claudian_report_agent (reuse agent_id to update; parent_agent_id builds the session/admin tree), but scoped to the whole project. Use claudian_report_agent for agents tied to one task. Status: running, idle, waiting, blocked, done, error.",
    schema: ReportProjectAgentSchema,
    handler(db, args) {
      const parsed = ReportProjectAgentSchema.parse(args);
      const project = getProject(db, parsed.project_key);
      const existing = db.prepare("SELECT * FROM project_agents WHERE project_id = ? AND agent_id = ?").get(project.id, parsed.agent_id) as any;
      const optional: Record<string, any> = {
        name: parsed.name, role: parsed.role, status: parsed.status, progress: parsed.progress,
        model: parsed.model, parent_agent_id: parsed.parent_agent_id, tokens: parsed.tokens,
        tool_uses: parsed.tool_uses, duration_ms: parsed.duration_ms, cost: parsed.cost,
        external_task_id: parsed.external_task_id, output_ref: parsed.output_ref,
      };
      if (existing) {
        const sets: string[] = ["updated_at = datetime('now')"];
        const vals: any[] = [];
        for (const [col, val] of Object.entries(optional)) {
          if (val !== undefined) { sets.push(`${col} = ?`); vals.push(val); }
        }
        vals.push(existing.id);
        db.prepare(`UPDATE project_agents SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
        return { project_key: project.key, agent_id: parsed.agent_id, updated: true };
      }
      db.prepare(`
        INSERT INTO project_agents (id, project_id, agent_id, parent_agent_id, name, role, status, progress, model, tokens, tool_uses, duration_ms, cost, external_task_id, output_ref)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuid(), project.id, parsed.agent_id, parsed.parent_agent_id ?? null,
        parsed.name ?? parsed.agent_id, parsed.role ?? null,
        parsed.status ?? "running", parsed.progress ?? null, parsed.model ?? null,
        parsed.tokens ?? null, parsed.tool_uses ?? null, parsed.duration_ms ?? null,
        parsed.cost ?? null, parsed.external_task_id ?? null, parsed.output_ref ?? null
      );
      return { project_key: project.key, agent_id: parsed.agent_id, created: true };
    },
  },
  {
    name: "claudian_list_project_agents",
    description: "List a project's project-level agents (the session/admin roster, independent of any single task; parent_agent_id links them into a tree). Each agent includes idle_minutes, derived 'stale', usage, and linkage.",
    schema: ListProjectAgentsSchema,
    handler(db, args) {
      const { project_key } = ListProjectAgentsSchema.parse(args);
      const project = getProject(db, project_key);
      return markStale(db.prepare(`SELECT ${AGENT_SELECT} FROM project_agents WHERE project_id = ? ORDER BY created_at`).all(project.id) as any[]);
    },
  },
];
