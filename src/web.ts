#!/usr/bin/env node

import express from "express";
import cors from "cors";
import multer from "multer";
import path from "path";
import fs from "fs";
import { getDb, DATA_DIR } from "./db.js";
import { tools } from "./tools.js";
import { uuid } from "./db.js";

const app = express();
app.use(cors());
app.use(express.json());

// Fresh db connection per request so we always see MCP server writes
app.use((_req, res, next) => {
  res.locals.db = getDb();
  res.on("finish", () => {
    try { res.locals.db.close(); } catch {}
  });
  next();
});

// Serve static frontend
app.use(express.static(path.join(__dirname, "..", "public")));

// Generic tool executor endpoint
app.post("/api/tools/:toolName", (req, res) => {
  const tool = tools.find((t) => t.name === req.params.toolName);
  if (!tool) {
    res.status(404).json({ error: `Tool '${req.params.toolName}' not found` });
    return;
  }
  try {
    const result = tool.handler(res.locals.db, req.body);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Convenience REST endpoints
app.get("/api/projects", (_req, res) => {
  const tool = tools.find((t) => t.name === "claudian_list_projects")!;
  res.json(tool.handler(res.locals.db, {}));
});

app.get("/api/projects/:key/board", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_board")!;
  try {
    const filters: any = { project_key: req.params.key };
    if (req.query.assignee) filters.assignee = req.query.assignee;
    if (req.query.epic_key) filters.epic_key = req.query.epic_key;
    if (req.query.status) filters.status = req.query.status;
    res.json(tool.handler(res.locals.db, filters));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/projects/:key/epics", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_list_epics")!;
  try {
    res.json(tool.handler(res.locals.db, { project_key: req.params.key }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/tasks/:key", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_get_task")!;
  try {
    res.json(tool.handler(res.locals.db, { task_key: req.params.key }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/tasks/:key/move", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_move_task")!;
  try {
    res.json(tool.handler(res.locals.db, { task_key: req.params.key, status: req.body.status }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/tasks/:key/assign", (req, res) => {
  try {
    const db = res.locals.db;
    const task = db.prepare("SELECT id FROM tasks WHERE key = ?").get(req.params.key.toUpperCase()) as any;
    if (!task) { res.status(404).json({ error: "Task not found" }); return; }
    db.prepare("UPDATE tasks SET assignee = ?, updated_at = datetime('now') WHERE id = ?").run(req.body.assignee || null, task.id);
    res.json({ key: req.params.key, assignee: req.body.assignee || null });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/tasks/:key/comment", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_add_comment")!;
  try {
    res.json(tool.handler(res.locals.db, { task_key: req.params.key, author: req.body.author, body: req.body.body }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/reviews", (_req, res) => {
  const tool = tools.find((t) => t.name === "claudian_pending_reviews")!;
  res.json(tool.handler(res.locals.db, {}));
});

app.get("/api/projects/:key/agents", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_agents_board")!;
  try {
    res.json(tool.handler(res.locals.db, { project_key: req.params.key }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/tasks/:key/agents", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_list_task_agents")!;
  try {
    res.json(tool.handler(res.locals.db, { task_key: req.params.key }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/projects/:key/project-agents", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_list_project_agents")!;
  try {
    res.json(tool.handler(res.locals.db, { project_key: req.params.key }));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/tasks/:key/agent-events", (req, res) => {
  const tool = tools.find((t) => t.name === "claudian_agent_events")!;
  try {
    const params: any = { task_key: req.params.key };
    if (req.query.agent_id) params.agent_id = req.query.agent_id;
    if (req.query.limit) params.limit = parseInt(req.query.limit as string, 10);
    res.json(tool.handler(res.locals.db, params));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// --- Attachments ---

const attachDir = path.join(DATA_DIR, "attachments");
if (!fs.existsSync(attachDir)) fs.mkdirSync(attachDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, attachDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      cb(null, `${uuid()}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

app.post("/api/tasks/:key/attachments", upload.single("file"), (req, res) => {
  try {
    const db = res.locals.db;
    const file = req.file;
    if (!file) { res.status(400).json({ error: "No file provided" }); return; }
    const task = db.prepare("SELECT id FROM tasks WHERE key = ?").get((req.params.key as string).toUpperCase()) as any;
    if (!task) { fs.unlinkSync(file.path); res.status(404).json({ error: "Task not found" }); return; }
    const id = uuid();
    db.prepare(
      "INSERT INTO task_attachments (id, task_id, filename, original_name, mime_type, size, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, task.id, file.filename, file.originalname, file.mimetype, file.size, req.body.uploaded_by || null);
    res.json({ id, filename: file.filename, original_name: file.originalname, mime_type: file.mimetype, size: file.size });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/tasks/:key/attachments", (req, res) => {
  try {
    const db = res.locals.db;
    const task = db.prepare("SELECT id FROM tasks WHERE key = ?").get(req.params.key.toUpperCase()) as any;
    if (!task) { res.status(404).json({ error: "Task not found" }); return; }
    const attachments = db.prepare("SELECT * FROM task_attachments WHERE task_id = ? ORDER BY created_at").all(task.id);
    res.json(attachments);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/api/attachments/:filename", (req, res) => {
  const filePath = path.join(attachDir, req.params.filename);
  if (!fs.existsSync(filePath)) { res.status(404).json({ error: "File not found" }); return; }
  res.sendFile(filePath);
});

app.delete("/api/attachments/:id", (req, res) => {
  try {
    const db = res.locals.db;
    const att = db.prepare("SELECT * FROM task_attachments WHERE id = ?").get(req.params.id) as any;
    if (!att) { res.status(404).json({ error: "Attachment not found" }); return; }
    const filePath = path.join(attachDir, att.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare("DELETE FROM task_attachments WHERE id = ?").run(req.params.id);
    res.json({ deleted: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

const port = parseInt(process.env.CLAUDIAN_PORT || "3737");
app.listen(port, () => {
  console.log(`Claudian board running at http://localhost:${port}`);
});
