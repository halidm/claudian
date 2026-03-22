import { z } from "zod";
import type Database from "better-sqlite3";
import { nextTaskKey, uuid } from "./db.js";

// --- Schemas ---

const CreateProjectSchema = z.object({
  key: z.string().describe("Short uppercase key, e.g. PEG, ZDX"),
  name: z.string().describe("Project name"),
  description: z.string().optional().describe("Project description"),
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
  epic_key: z.string().optional().describe("Epic key to attach to"),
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
      const { key, name, description } = CreateProjectSchema.parse(args);
      const id = uuid();
      const upperKey = key.toUpperCase();
      db.prepare("INSERT INTO projects (id, key, name, description) VALUES (?, ?, ?, ?)").run(id, upperKey, name, description ?? null);
      return { id, key: upperKey, name, description };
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

  // --- Epics ---
  {
    name: "claudian_create_epic",
    description: "Create an epic under a project.",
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
    description: "List epics for a project.",
    schema: ListEpicsSchema,
    handler(db, args) {
      const { project_key } = ListEpicsSchema.parse(args);
      const project = getProject(db, project_key);
      return db.prepare("SELECT * FROM epics WHERE project_id = ? ORDER BY created_at").all(project.id);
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
    description: "Create a new task (task, bug, story, spike, subtask) in a project. Optionally attach to an epic, set assignee, labels, parent task, architecture decision, or flag for human review.",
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
      return { ...task, comments, labels, subtasks, attachments };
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
      let sql = `SELECT t.key, t.title, t.type, t.status, t.priority, t.assignee, t.reviewer, t.requires_human_review, e.key as epic_key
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
];
