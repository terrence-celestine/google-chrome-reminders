// Popup only ever reads/writes chrome.storage.sync directly. It never touches
// chrome.alarms — background.js's storage.onChanged listener is solely
// responsible for scheduling, so there's a single source of truth.

const SIZE_LIMIT_BYTES = 7000; // stay under the ~8KB per-item sync quota

const form = document.getElementById('task-form');
const titleInput = document.getElementById('title-input');
const dueInput = document.getElementById('due-input');
const repeatInput = document.getElementById('repeat-input');
const submitBtn = document.getElementById('submit-btn');
const cancelBtn = document.getElementById('cancel-btn');
const errorMsg = document.getElementById('error-msg');
const taskList = document.getElementById('task-list');
const emptyMsg = document.getElementById('empty-msg');

let editingId = null;

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.hidden = false;
}

function clearError() {
  errorMsg.hidden = true;
  errorMsg.textContent = '';
}

function resetForm() {
  form.reset();
  editingId = null;
  submitBtn.textContent = 'Add';
  cancelBtn.hidden = true;
}

function makeId() {
  return `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

async function getTasks() {
  const { tasks = [] } = await chrome.storage.sync.get('tasks');
  return tasks;
}

async function saveTasks(tasks) {
  const size = new TextEncoder().encode(JSON.stringify(tasks)).length;
  if (size > SIZE_LIMIT_BYTES) {
    showError('Task list is full — delete some tasks first.');
    return false;
  }
  await chrome.storage.sync.set({ tasks });
  return true;
}

function formatDue(dueAt) {
  return new Date(dueAt).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function render(tasks) {
  taskList.innerHTML = '';
  const sorted = [...tasks].sort((a, b) => a.dueAt - b.dueAt);
  emptyMsg.hidden = sorted.length > 0;

  for (const task of sorted) {
    const li = document.createElement('li');

    const info = document.createElement('div');
    info.className = 'task-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'task-title';
    titleRow.textContent = task.title;
    if (task.repeatDaily) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = 'Daily';
      titleRow.appendChild(badge);
    }

    const timeRow = document.createElement('div');
    timeRow.className = 'task-time';
    timeRow.textContent = formatDue(task.dueAt);

    info.appendChild(titleRow);
    info.appendChild(timeRow);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-btn';
    deleteBtn.textContent = '×';
    deleteBtn.title = 'Delete';
    deleteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const all = await getTasks();
      const remaining = all.filter((t) => t.id !== task.id);
      await saveTasks(remaining);
      if (editingId === task.id) resetForm();
    });

    li.appendChild(info);
    li.appendChild(deleteBtn);
    li.addEventListener('click', () => startEdit(task));

    taskList.appendChild(li);
  }
}

function toDatetimeLocalValue(dueAt) {
  const d = new Date(dueAt);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function startEdit(task) {
  clearError();
  editingId = task.id;
  titleInput.value = task.title;
  dueInput.value = toDatetimeLocalValue(task.dueAt);
  repeatInput.checked = task.repeatDaily;
  submitBtn.textContent = 'Save';
  cancelBtn.hidden = false;
}

cancelBtn.addEventListener('click', () => {
  clearError();
  resetForm();
});

document.getElementById('test-notification-btn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TEST_NOTIFICATION' });
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();

  const title = titleInput.value.trim();
  const dueAt = new Date(dueInput.value).getTime();
  const repeatDaily = repeatInput.checked;

  if (!title) {
    showError('Title is required.');
    return;
  }
  if (Number.isNaN(dueAt)) {
    showError('A valid due date/time is required.');
    return;
  }

  const tasks = await getTasks();

  if (editingId) {
    const existing = tasks.find((t) => t.id === editingId);
    if (existing) {
      existing.title = title;
      existing.dueAt = dueAt;
      existing.repeatDaily = repeatDaily;
      existing.warnFired = false;
      existing.dueFired = false;
    }
  } else {
    tasks.push({
      id: makeId(),
      title,
      dueAt,
      repeatDaily,
      warnFired: false,
      dueFired: false,
    });
  }

  const ok = await saveTasks(tasks);
  if (ok) resetForm();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'sync' || !changes.tasks) return;
  render(changes.tasks.newValue || []);
});

getTasks().then(render);
