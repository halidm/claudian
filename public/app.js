const API = '';

const COLUMNS = [
  { id: 'backlog', label: 'Backlog', color: 'var(--col-backlog)' },
  { id: 'todo', label: 'To Do', color: 'var(--col-todo)' },
  { id: 'in_progress', label: 'In Progress', color: 'var(--col-in-progress)' },
  { id: 'review', label: 'Review', color: 'var(--col-review)' },
  { id: 'qa', label: 'QA', color: 'var(--col-qa)' },
  { id: 'done', label: 'Done', color: 'var(--col-done)' },
  { id: 'cancelled', label: 'Cancelled', color: 'var(--col-cancelled)' },
];

const STATUS_COLORS = Object.fromEntries(COLUMNS.map(c => [c.id, c.color]));

let currentProject = null;
let boardData = null;

// --- API helpers ---

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

// --- Init ---

async function init() {
  await loadProjects();
  await loadReviewCount();

  document.getElementById('project-select').addEventListener('change', (e) => {
    currentProject = e.target.value || null;
    document.getElementById('add-task-btn').disabled = !currentProject;
    loadBoard();
    loadEpics();
  });
  document.getElementById('add-task-btn').addEventListener('click', openCreateModal);
  document.getElementById('create-close').addEventListener('click', closeCreateModal);
  document.getElementById('create-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeCreateModal();
  });
  document.getElementById('create-submit').addEventListener('click', submitCreateTask);
  document.getElementById('epic-filter').addEventListener('change', () => loadBoard());
  document.getElementById('assignee-filter').addEventListener('change', () => loadBoard());
  document.getElementById('refresh-btn').addEventListener('click', () => loadBoard());
  document.getElementById('reviews-btn').addEventListener('click', toggleReviewsPanel);
  document.getElementById('reviews-close').addEventListener('click', toggleReviewsPanel);
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.getElementById('comment-submit').addEventListener('click', submitComment);
  document.getElementById('modal-save').addEventListener('click', saveTaskChanges);
  document.getElementById('attachment-input').addEventListener('change', uploadAttachment);

  // Inline edit: title
  document.getElementById('edit-title-btn').addEventListener('click', () => {
    document.getElementById('modal-title-row').classList.add('hidden');
    document.getElementById('modal-title-edit').classList.remove('hidden');
    document.getElementById('modal-title-input').focus();
  });
  document.getElementById('edit-title-save').addEventListener('click', saveInlineTitle);
  document.getElementById('edit-title-cancel').addEventListener('click', () => {
    document.getElementById('modal-title-edit').classList.add('hidden');
    document.getElementById('modal-title-row').classList.remove('hidden');
  });

  // Inline edit: description
  document.getElementById('edit-desc-btn').addEventListener('click', () => {
    document.getElementById('modal-desc-row').classList.add('hidden');
    document.getElementById('modal-desc-edit').classList.remove('hidden');
    document.getElementById('modal-desc-input').focus();
  });
  document.getElementById('edit-desc-save').addEventListener('click', saveInlineDesc);
  document.getElementById('edit-desc-cancel').addEventListener('click', () => {
    document.getElementById('modal-desc-edit').classList.add('hidden');
    document.getElementById('modal-desc-row').classList.remove('hidden');
  });

  // Auto-refresh every 10s
  setInterval(() => {
    if (currentProject) loadBoard();
    loadReviewCount();
  }, 10000);
}

async function loadProjects() {
  const projects = await api('/api/projects');
  const sel = document.getElementById('project-select');
  sel.innerHTML = '<option value="">Select project...</option>';
  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p.key;
    opt.textContent = `${p.key} - ${p.name}`;
    sel.appendChild(opt);
  }
}

async function loadEpics() {
  const sel = document.getElementById('epic-filter');
  sel.innerHTML = '<option value="">All epics</option>';
  if (!currentProject) return;
  try {
    const epics = await api(`/api/projects/${currentProject}/epics`);
    for (const e of epics) {
      const opt = document.createElement('option');
      opt.value = e.key;
      opt.textContent = `${e.key} - ${e.name}`;
      sel.appendChild(opt);
    }
  } catch {}
}

async function loadBoard() {
  const board = document.getElementById('board');
  if (!currentProject) {
    board.innerHTML = '<div class="empty-state">Select a project to view the board</div>';
    return;
  }

  const params = new URLSearchParams();
  const epicFilter = document.getElementById('epic-filter').value;
  const assigneeFilter = document.getElementById('assignee-filter').value;
  if (epicFilter) params.set('epic_key', epicFilter);
  if (assigneeFilter) params.set('assignee', assigneeFilter);

  const qs = params.toString() ? '?' + params.toString() : '';
  boardData = await api(`/api/projects/${currentProject}/board${qs}`);

  renderBoard(boardData);
  updateAssigneeFilter(boardData);
}

function updateAssigneeFilter(data) {
  const sel = document.getElementById('assignee-filter');
  const current = sel.value;
  const assignees = new Set();
  for (const col of Object.values(data.board)) {
    for (const t of col) {
      if (t.assignee) assignees.add(t.assignee);
    }
  }
  sel.innerHTML = '<option value="">All assignees</option>';
  for (const a of [...assignees].sort()) {
    const opt = document.createElement('option');
    opt.value = a;
    opt.textContent = a;
    if (a === current) opt.selected = true;
    sel.appendChild(opt);
  }
}

// --- Render board ---

function renderBoard(data) {
  const board = document.getElementById('board');
  board.innerHTML = '';

  for (const col of COLUMNS) {
    const tasks = data.board[col.id] || [];
    const column = document.createElement('div');
    column.className = 'column';
    column.innerHTML = `
      <div class="column-header">
        <h3><span class="column-dot" style="background:${col.color}"></span>${col.label}</h3>
        <span class="column-count">${tasks.length}</span>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'column-body';
    body.dataset.status = col.id;

    // Drop zone
    body.addEventListener('dragover', (e) => {
      e.preventDefault();
      body.classList.add('drag-over');
    });
    body.addEventListener('dragleave', () => {
      body.classList.remove('drag-over');
    });
    body.addEventListener('drop', async (e) => {
      e.preventDefault();
      body.classList.remove('drag-over');
      const taskKey = e.dataTransfer.getData('text/plain');
      if (!taskKey) return;
      try {
        await api(`/api/tasks/${taskKey}/move`, { method: 'POST', body: { status: col.id } });
        loadBoard();
      } catch (err) {
        console.error('Move failed:', err);
      }
    });

    for (const task of tasks) {
      body.appendChild(renderCard(task));
    }

    if (tasks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No tasks';
      body.appendChild(empty);
    }

    column.appendChild(body);
    board.appendChild(column);
  }
}

function renderCard(task) {
  const card = document.createElement('div');
  card.className = 'card';
  card.draggable = true;

  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', task.key);
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
  });
  card.addEventListener('click', () => openTaskModal(task.key));

  card.innerHTML = `
    <div class="card-header">
      <span class="task-key">${task.key}</span>
      <div style="display:flex;gap:4px;align-items:center">
        <span class="task-type-badge type-${task.type}">${task.type}</span>
        <span class="priority-badge priority-${task.priority}">${task.priority}</span>
      </div>
    </div>
    <div class="card-title">${escapeHtml(task.title)}</div>
    <div class="card-footer">
      <div class="card-labels">
        ${task.requires_human_review ? '<span class="human-review-flag">NEEDS REVIEW</span>' : ''}
        ${task.epic_key ? `<span class="label-tag">${task.epic_key}</span>` : ''}
      </div>
      ${task.assignee ? `<span class="assignee-badge">${escapeHtml(task.assignee)}</span>` : ''}
    </div>
  `;
  return card;
}

// --- Task modal ---

async function openTaskModal(taskKey) {
  try {
    const task = await api(`/api/tasks/${taskKey}`);
    const overlay = document.getElementById('modal-overlay');

    document.getElementById('modal-key').textContent = task.key;
    document.getElementById('modal-title-display').textContent = task.title;
    document.getElementById('modal-title-input').value = task.title;
    document.getElementById('modal-title-row').classList.remove('hidden');
    document.getElementById('modal-title-edit').classList.add('hidden');

    const typeBadge = document.getElementById('modal-type');
    typeBadge.textContent = task.type;
    typeBadge.className = `task-type-badge type-${task.type}`;

    const priBadge = document.getElementById('modal-priority');
    priBadge.textContent = task.priority;
    priBadge.className = `priority-badge priority-${task.priority}`;

    // Action controls
    document.getElementById('modal-status').value = task.status;
    document.getElementById('modal-assignee').value = task.assignee || '';
    document.getElementById('modal-priority-select').value = task.priority;

    // Meta
    const meta = document.getElementById('modal-meta');
    meta.innerHTML = `
      ${task.reviewer ? `<span>Reviewer: <strong>${escapeHtml(task.reviewer)}</strong></span>` : ''}
      ${task.requires_human_review ? '<span class="human-review-flag">HUMAN REVIEW REQUIRED</span>' : ''}
      ${task.labels && task.labels.length ? `<span>Labels: ${task.labels.map(l => `<span class="label-tag">${escapeHtml(l)}</span>`).join(' ')}</span>` : ''}
    `;

    // Architecture decision in meta
    if (task.architecture_decision) {
      meta.innerHTML += `<span>Arch: ${escapeHtml(task.architecture_decision)}</span>`;
    }

    // Description
    document.getElementById('modal-desc-display').textContent = task.description || '';
    document.getElementById('modal-desc-input').value = task.description || '';
    document.getElementById('modal-desc-row').classList.remove('hidden');
    document.getElementById('modal-desc-edit').classList.add('hidden');

    // Human review note in meta
    if (task.requires_human_review && task.human_review_note) {
      meta.innerHTML += `<span class="text-muted">Review Note: ${escapeHtml(task.human_review_note)}</span>`;
    }

    // Subtasks
    const subtasksEl = document.getElementById('modal-subtasks');
    if (task.subtasks && task.subtasks.length) {
      subtasksEl.innerHTML = `<h4>Subtasks</h4>`;
      for (const st of task.subtasks) {
        const color = STATUS_COLORS[st.status] || 'var(--text-muted)';
        subtasksEl.innerHTML += `
          <div class="subtask-item">
            <span class="subtask-status" style="background:${color}"></span>
            <span class="task-key">${st.key}</span>
            <span>${escapeHtml(st.title)}</span>
            ${st.assignee ? `<span class="assignee-badge">${escapeHtml(st.assignee)}</span>` : ''}
          </div>
        `;
      }
      subtasksEl.classList.remove('hidden');
    } else {
      subtasksEl.classList.add('hidden');
    }

    // Attachments
    const attachEl = document.getElementById('modal-attachments');
    if (task.attachments && task.attachments.length) {
      attachEl.innerHTML = task.attachments.map(a => {
        const isImage = a.mime_type.startsWith('image/');
        return `
          <div class="attachment-item">
            ${isImage
              ? `<img src="/api/attachments/${a.filename}" alt="${escapeHtml(a.original_name)}" onclick="openLightbox('/api/attachments/${a.filename}')" />`
              : `<a class="attachment-file" href="/api/attachments/${a.filename}" target="_blank">${escapeHtml(a.original_name)}</a>`
            }
            <div class="attachment-name" title="${escapeHtml(a.original_name)}">${escapeHtml(a.original_name)}</div>
            <button class="attachment-delete" onclick="event.stopPropagation(); deleteAttachment('${a.id}', '${taskKey}')">&times;</button>
          </div>
        `;
      }).join('');
      attachEl.classList.remove('hidden');
    } else {
      attachEl.innerHTML = '';
      attachEl.classList.add('hidden');
    }

    // Comments
    const commentsEl = document.getElementById('modal-comments');
    if (task.comments && task.comments.length) {
      commentsEl.innerHTML = task.comments.map(c => `
        <div class="comment">
          <span class="comment-author">${escapeHtml(c.author)}</span>
          <span class="comment-date">${c.created_at}</span>
          <div class="comment-body">${escapeHtml(c.body)}</div>
        </div>
      `).join('');
    } else {
      commentsEl.innerHTML = '<div class="empty-state">No comments yet</div>';
    }

    // Store task key for comment submission
    overlay.dataset.taskKey = taskKey;
    overlay.classList.remove('hidden');
  } catch (err) {
    console.error('Failed to load task:', err);
  }
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

async function saveTaskChanges() {
  const overlay = document.getElementById('modal-overlay');
  const taskKey = overlay.dataset.taskKey;
  const status = document.getElementById('modal-status').value;
  const assignee = document.getElementById('modal-assignee').value.trim();
  const priority = document.getElementById('modal-priority-select').value;
  try {
    await Promise.all([
      api(`/api/tasks/${taskKey}/move`, { method: 'POST', body: { status } }),
      api(`/api/tasks/${taskKey}/assign`, { method: 'POST', body: { assignee: assignee || null } }),
      api(`/api/tools/claudian_update_task`, { method: 'POST', body: { task_key: taskKey, priority } }),
    ]);
    await openTaskModal(taskKey);
    loadBoard();
  } catch (err) {
    console.error('Save failed:', err);
  }
}

async function submitComment() {
  const overlay = document.getElementById('modal-overlay');
  const taskKey = overlay.dataset.taskKey;
  const author = document.getElementById('comment-author').value.trim();
  const body = document.getElementById('comment-body').value.trim();
  if (!author || !body) return;

  try {
    await api(`/api/tasks/${taskKey}/comment`, { method: 'POST', body: { author, body } });
    document.getElementById('comment-body').value = '';
    openTaskModal(taskKey); // Refresh
  } catch (err) {
    console.error('Comment failed:', err);
  }
}

// --- Reviews panel ---

async function loadReviewCount() {
  try {
    const reviews = await api('/api/reviews');
    document.getElementById('review-count').textContent = reviews.length;
  } catch {}
}

async function toggleReviewsPanel() {
  const panel = document.getElementById('reviews-panel');
  if (panel.classList.contains('hidden')) {
    const reviews = await api('/api/reviews');
    const list = document.getElementById('reviews-list');
    if (reviews.length === 0) {
      list.innerHTML = '<div class="empty-state">No pending reviews</div>';
    } else {
      list.innerHTML = reviews.map(r => `
        <div class="review-item" onclick="openTaskModal('${r.key}')">
          <span class="task-key">${r.key}</span>
          <strong>${escapeHtml(r.title)}</strong>
          <div style="font-size:12px;color:var(--text-muted);margin-top:4px">
            Project: ${r.project_key} | Assignee: ${r.assignee || 'unassigned'}
          </div>
          ${r.human_review_note ? `<div class="review-note">${escapeHtml(r.human_review_note)}</div>` : ''}
        </div>
      `).join('');
    }
    panel.classList.remove('hidden');
  } else {
    panel.classList.add('hidden');
  }
}

// --- Inline edit save ---

async function saveInlineTitle() {
  const overlay = document.getElementById('modal-overlay');
  const taskKey = overlay.dataset.taskKey;
  const title = document.getElementById('modal-title-input').value.trim();
  if (!title) return;
  try {
    await api(`/api/tools/claudian_update_task`, { method: 'POST', body: { task_key: taskKey, title } });
    document.getElementById('modal-title-display').textContent = title;
    document.getElementById('modal-title-edit').classList.add('hidden');
    document.getElementById('modal-title-row').classList.remove('hidden');
    loadBoard();
  } catch (err) {
    console.error('Title save failed:', err);
  }
}

async function saveInlineDesc() {
  const overlay = document.getElementById('modal-overlay');
  const taskKey = overlay.dataset.taskKey;
  const description = document.getElementById('modal-desc-input').value.trim();
  try {
    await api(`/api/tools/claudian_update_task`, { method: 'POST', body: { task_key: taskKey, description } });
    document.getElementById('modal-desc-display').textContent = description;
    document.getElementById('modal-desc-edit').classList.add('hidden');
    document.getElementById('modal-desc-row').classList.remove('hidden');
  } catch (err) {
    console.error('Description save failed:', err);
  }
}

// --- Attachments ---

async function uploadAttachment() {
  const input = document.getElementById('attachment-input');
  const file = input.files[0];
  if (!file) return;
  const overlay = document.getElementById('modal-overlay');
  const taskKey = overlay.dataset.taskKey;
  const status = document.getElementById('attachment-status');
  status.textContent = 'Uploading...';

  const form = new FormData();
  form.append('file', file);

  try {
    const res = await fetch(`${API}/api/tasks/${taskKey}/attachments`, { method: 'POST', body: form });
    if (!res.ok) throw new Error('Upload failed');
    status.textContent = '';
    input.value = '';
    openTaskModal(taskKey);
  } catch (err) {
    status.textContent = 'Upload failed';
    console.error(err);
  }
}

async function deleteAttachment(attachmentId, taskKey) {
  try {
    await fetch(`${API}/api/attachments/${attachmentId}`, { method: 'DELETE' });
    openTaskModal(taskKey);
  } catch (err) {
    console.error('Delete failed:', err);
  }
}

function openLightbox(src) {
  const overlay = document.createElement('div');
  overlay.className = 'lightbox-overlay';
  overlay.innerHTML = `<img src="${src}" />`;
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
}

// --- Create task ---

function openCreateModal() {
  if (!currentProject) return;
  // Populate epic dropdown from current filter list
  const epicFilter = document.getElementById('epic-filter');
  const createEpic = document.getElementById('create-epic');
  createEpic.innerHTML = '<option value="">No epic</option>';
  for (const opt of epicFilter.options) {
    if (opt.value) {
      const clone = opt.cloneNode(true);
      createEpic.appendChild(clone);
    }
  }
  // Reset form
  document.getElementById('create-title').value = '';
  document.getElementById('create-description').value = '';
  document.getElementById('create-type').value = 'task';
  document.getElementById('create-priority').value = 'medium';
  document.getElementById('create-assignee').value = '';
  document.getElementById('create-status').value = 'backlog';
  document.getElementById('create-overlay').classList.remove('hidden');
  document.getElementById('create-title').focus();
}

function closeCreateModal() {
  document.getElementById('create-overlay').classList.add('hidden');
}

async function submitCreateTask() {
  const title = document.getElementById('create-title').value.trim();
  if (!title) return;

  const body = {
    project_key: currentProject,
    title,
    description: document.getElementById('create-description').value.trim() || undefined,
    type: document.getElementById('create-type').value,
    priority: document.getElementById('create-priority').value,
    assignee: document.getElementById('create-assignee').value.trim() || undefined,
    epic_key: document.getElementById('create-epic').value || undefined,
  };

  try {
    const result = await api('/api/tools/claudian_create_task', { method: 'POST', body });
    const status = document.getElementById('create-status').value;
    if (status !== 'backlog') {
      await api(`/api/tasks/${result.key}/move`, { method: 'POST', body: { status } });
    }
    closeCreateModal();
    loadBoard();
  } catch (err) {
    console.error('Create failed:', err);
  }
}

// --- Util ---

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Boot
init();
