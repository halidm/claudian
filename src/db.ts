import Database from "better-sqlite3";
import path from "path";
import os from "os";
import fs from "fs";

export const DATA_DIR = process.env.CLAUDIAN_DATA_DIR || path.join(os.homedir(), ".claudian");

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): Database.Database {
  ensureDataDir();
  const dbPath = path.join(DATA_DIR, "claudian.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      agent_lifecycle_mode TEXT NOT NULL DEFAULT 'orchestrator_owned' CHECK (agent_lifecycle_mode IN ('orchestrator_owned', 'agent_owned')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS epics (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      epic_id TEXT REFERENCES epics(id) ON DELETE SET NULL,
      key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT,
      type TEXT NOT NULL DEFAULT 'task' CHECK (type IN ('task', 'bug', 'story', 'spike', 'subtask')),
      status TEXT NOT NULL DEFAULT 'backlog' CHECK (status IN ('backlog', 'todo', 'in_progress', 'review', 'qa', 'done', 'cancelled')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
      assignee TEXT,
      reviewer TEXT,
      architecture_decision TEXT,
      requires_human_review INTEGER NOT NULL DEFAULT 0,
      human_review_note TEXT,
      parent_task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      author TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_labels (
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      PRIMARY KEY (task_id, label)
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_epic ON tasks(epic_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee);
    CREATE INDEX IF NOT EXISTS idx_epics_project ON epics(project_id);
    CREATE INDEX IF NOT EXISTS idx_comments_task ON task_comments(task_id);

    CREATE TABLE IF NOT EXISTS task_attachments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      uploaded_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_attachments_task ON task_attachments(task_id);

    CREATE TABLE IF NOT EXISTS task_agents (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      parent_agent_id TEXT,
      name TEXT NOT NULL,
      role TEXT,
      status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'idle', 'waiting', 'blocked', 'done', 'error')),
      progress TEXT,
      model TEXT,
      tokens INTEGER,
      tool_uses INTEGER,
      duration_ms INTEGER,
      cost REAL,
      external_task_id TEXT,
      output_ref TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (task_id, agent_id)
    );

    CREATE INDEX IF NOT EXISTS idx_agents_task ON task_agents(task_id);
    CREATE INDEX IF NOT EXISTS idx_agents_parent ON task_agents(parent_agent_id);

    CREATE TABLE IF NOT EXISTS project_agents (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      parent_agent_id TEXT,
      name TEXT NOT NULL,
      role TEXT,
      status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'idle', 'waiting', 'blocked', 'done', 'error')),
      progress TEXT,
      model TEXT,
      tokens INTEGER,
      tool_uses INTEGER,
      duration_ms INTEGER,
      cost REAL,
      external_task_id TEXT,
      output_ref TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (project_id, agent_id)
    );

    CREATE INDEX IF NOT EXISTS idx_project_agents_project ON project_agents(project_id);

    CREATE TABLE IF NOT EXISTS agent_events (
      id TEXT PRIMARY KEY,
      agent_row_id TEXT NOT NULL REFERENCES task_agents(id) ON DELETE CASCADE,
      status TEXT,
      progress TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_agent_events_agent ON agent_events(agent_row_id);
  `);

  // Additively upgrade existing databases that predate the agent usage/linkage columns.
  ensureColumns(db, "task_agents", {
    tokens: "INTEGER",
    tool_uses: "INTEGER",
    duration_ms: "INTEGER",
    cost: "REAL",
    external_task_id: "TEXT",
    output_ref: "TEXT",
  });
  ensureColumns(db, "projects", {
    agent_lifecycle_mode: "TEXT NOT NULL DEFAULT 'orchestrator_owned'",
  });
  // Rebuild task_agents once if its CHECK predates the 'blocked' status.
  ensureAgentStatus(db);

  // Track sequence numbers per project for task keys
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_sequences (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      next_val INTEGER NOT NULL DEFAULT 1
    );
  `);
}

// Idempotently add columns to an existing table (SQLite ADD COLUMN errors if it exists).
function ensureColumns(db: Database.Database, table: string, cols: Record<string, string>): void {
  const existing = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name));
  for (const [name, type] of Object.entries(cols)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}

// SQLite can't ALTER a CHECK constraint, so rebuild task_agents once if it predates 'blocked'.
// Ids are preserved, so agent_events foreign keys stay valid; we disable FK enforcement during
// the swap so DROP TABLE doesn't cascade-delete the event history.
function ensureAgentStatus(db: Database.Database): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='task_agents'").get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'blocked'")) return;
  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    db.exec(`
      CREATE TABLE task_agents_new (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL,
        parent_agent_id TEXT,
        name TEXT NOT NULL,
        role TEXT,
        status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'idle', 'waiting', 'blocked', 'done', 'error')),
        progress TEXT,
        model TEXT,
        tokens INTEGER,
        tool_uses INTEGER,
        duration_ms INTEGER,
        cost REAL,
        external_task_id TEXT,
        output_ref TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (task_id, agent_id)
      );
      INSERT INTO task_agents_new SELECT
        id, task_id, agent_id, parent_agent_id, name, role, status, progress, model,
        tokens, tool_uses, duration_ms, cost, external_task_id, output_ref, created_at, updated_at
      FROM task_agents;
      DROP TABLE task_agents;
      ALTER TABLE task_agents_new RENAME TO task_agents;
      CREATE INDEX IF NOT EXISTS idx_agents_task ON task_agents(task_id);
      CREATE INDEX IF NOT EXISTS idx_agents_parent ON task_agents(parent_agent_id);
    `);
  })();
  db.pragma("foreign_keys = ON");
}

export function nextTaskKey(db: Database.Database, projectId: string): string {
  const project = db.prepare("SELECT key FROM projects WHERE id = ?").get(projectId) as { key: string } | undefined;
  if (!project) throw new Error(`Project ${projectId} not found`);

  const row = db.prepare("SELECT next_val FROM project_sequences WHERE project_id = ?").get(projectId) as { next_val: number } | undefined;
  if (!row) {
    db.prepare("INSERT INTO project_sequences (project_id, next_val) VALUES (?, 2)").run(projectId);
    return `${project.key}-1`;
  }

  db.prepare("UPDATE project_sequences SET next_val = next_val + 1 WHERE project_id = ?").run(projectId);
  return `${project.key}-${row.next_val}`;
}

export function uuid(): string {
  return crypto.randomUUID();
}
