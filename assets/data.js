'use strict';

const storageKey = 'taskline:app:v1';
const recoveryKey = 'taskline:app:v1:recovery';
const periods = { week: 'Неделя', month: 'Месяц', all: 'Всё время' };
const sortModes = { newest: 'По новизне', due: 'По сроку' };

function localDate(now = new Date()) {
  return [String(now.getFullYear()).padStart(4, '0'), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
}

function validDueDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const day = new Date(value + 'T12:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

function periodStart(period, now) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === 'month') start.setDate(1);
  else start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start.getTime();
}

function measureProgress(items, period, now = new Date()) {
  const start = period === 'all' ? -Infinity : periodStart(period, now);
  let done = 0;
  let total = 0;
  for (const task of items) {
    if (period !== 'all' && (task.createdAt < start || task.createdAt > now.getTime())) continue;
    total++;
    if (task.done) done++;
  }
  return { done, total };
}

function compareTasks(a, b, sortMode) {
  if (sortMode === 'due' && a.date !== b.date) {
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date < b.date ? -1 : 1;
  }
  return b.createdAt - a.createdAt;
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000000;
}

function readState() {
  const empty = { tasks: [], theme: null, period: 'week', sortMode: 'newest' };
  let raw;
  try { raw = localStorage.getItem(storageKey); }
  catch { return { state: empty, issue: 'unavailable', damaged: null }; }
  if (raw === null) return { state: empty, issue: null, damaged: null };
  let data;
  try { data = JSON.parse(raw); }
  catch { return { state: empty, issue: 'damaged', damaged: raw }; }
  if (!Array.isArray(data?.tasks)) return { state: empty, issue: 'damaged', damaged: raw };

  const ids = new Set();
  const tasks = [];
  let damaged = false;
  for (const task of data.tasks) {
    if (!task || typeof task.id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(task.id) ||
      ids.has(task.id) || typeof task.title !== 'string' || !task.title.trim() || !validTimestamp(task.createdAt)) {
      damaged = true;
      continue;
    }
    ids.add(task.id);
    if (typeof task.description !== 'string' || typeof task.done !== 'boolean' ||
      (task.date !== '' && !validDueDate(task.date)) ||
      (task.done ? !validTimestamp(task.completedAt) : task.completedAt !== null)) damaged = true;
    tasks.push({
      id: task.id, title: task.title, description: typeof task.description === 'string' ? task.description : '',
      date: validDueDate(task.date) ? task.date : '', done: task.done === true, createdAt: task.createdAt,
      completedAt: task.done === true && validTimestamp(task.completedAt) ? task.completedAt : null
    });
  }
  const state = {
    tasks, theme: ['light', 'dark'].includes(data.theme) ? data.theme : null,
    period: Object.hasOwn(periods, data.period) ? data.period : 'week',
    sortMode: Object.hasOwn(sortModes, data.sortMode) ? data.sortMode : 'newest'
  };
  return { state, issue: damaged ? 'damaged' : null, damaged: damaged ? raw : null };
}

function writeState(state, damaged) {
  // Preserve damaged data before replacing it. A failed backup leaves the original intact.
  if (damaged !== null) localStorage.setItem(recoveryKey, damaged);
  localStorage.setItem(storageKey, JSON.stringify(state));
}

let fallbackId = 0;
function newTaskId(tasks, removals) {
  let id;
  do {
    id = globalThis.crypto?.randomUUID?.() ??
      `task-${Date.now().toString(36)}-${(++fallbackId).toString(36)}`;
  } while (tasks.some((task) => task.id === id) || removals.has(id));
  return id;
}
