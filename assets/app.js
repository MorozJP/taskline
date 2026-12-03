'use strict';

const strokes = {
  logo: '<path d="M5 7h14M5 12h10M5 17h6"/>',
  all: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 10h8m-8 4h8"/>',
  active: '<circle cx="12" cy="12" r="7.5"/>',
  done: '<circle cx="12" cy="12" r="7.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  moon: '<path d="M20 15.1A8 8 0 0 1 8.9 4a8 8 0 1 0 11.1 11.1Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  tick: '<path d="m5 12 4 4L19 6"/>',
  edit: '<path d="m13.5 6.5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5"/>',
  notes: '<rect x="4.5" y="5" width="15" height="14" rx="2.5"/><path d="M8 10h8m-8 4h5"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  sort: '<path d="M4 6h16M4 12h11M4 18h6"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>'
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${strokes[name]}</svg>`;

const filters = { all: 'Все', active: 'Активные', done: 'Завершённые' };
const headings = { all: 'Мои задачи', active: 'Активные задачи', done: 'Завершённые задачи' };
const stage = document.querySelector('#stage');
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const taskPlural = new Intl.PluralRules('ru');
const loaded = readState();
const { state } = loaded;
let { tasks, period, sortMode } = state;
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let themePreference = state.theme;
let theme = themePreference ?? (systemTheme.matches ? 'dark' : 'light');
let damaged = loaded.damaged;
let storageIssue = loaded.issue;
let filter = 'all';
let editing = null;
const drafts = new Map();
const removals = new Map();
const expandedDescriptions = new Set();
let renderedRows = new Map();

function showStorageIssue() {
  const notice = stage.querySelector('#storage-notice');
  notice.hidden = !storageIssue;
  notice.textContent = storageIssue === 'damaged' ?
    'Часть сохранённых данных повреждена. Доступные задачи восстановлены. Исходная запись будет сохранена отдельно при следующем изменении.' :
    'Не удалось сохранить данные в браузере. Последние изменения доступны только в этой вкладке.';
}

function persist() {
  try {
    writeState({ tasks, theme: themePreference, period, sortMode }, damaged);
    damaged = null;
    storageIssue = null;
  } catch {
    storageIssue = 'unavailable';
  }
  showStorageIssue();
  return !storageIssue;
}

systemTheme.addEventListener('change', ({ matches }) => {
  if (themePreference) return;
  theme = matches ? 'dark' : 'light';
  setTheme();
});

function setTheme() {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(stage.querySelector('.sidebar')).backgroundColor;
  const label = theme === 'light' ? 'Тёмная тема' : 'Светлая тема';
  stage.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.setAttribute('aria-label', label);
    button.innerHTML = icon(theme === 'light' ? 'moon' : 'sun') +
      (button.classList.contains('theme-desktop') ? `<span>${label}</span>` : '');
  });
}

function fields(prefix, editingTask = false) {
  return `<label class="sr-only" for="${prefix}-title">Название задачи</label>
    <input id="${prefix}-title" name="title" dir="auto" class="field task-input" placeholder="Название задачи" enterkeyhint="${editingTask ? 'done' : 'go'}" maxlength="260" required>
    <label class="sr-only" for="${prefix}-date">Срок (необязательно)</label>
    <input id="${prefix}-date" name="date" type="date" class="field date-input" title="Срок (необязательно)">
    <p class="form-error" id="${prefix}-error" hidden>Введите название задачи.</p>`;
}

function descriptionField(prefix) {
  return `<label class="sr-only" for="${prefix}-description">Описание задачи (необязательно)</label>
    <textarea class="field description-field" id="${prefix}-description" name="description" dir="auto" rows="3" placeholder="Описание задачи"></textarea>`;
}

function composerDescription() {
  return `<div class="composer-description">
    <button class="plain description-trigger" type="button" data-action="composer-description" aria-expanded="false"
      aria-controls="new-description-panel">${icon('plus')}<span>Добавить описание</span></button>
    <div class="description-panel" id="new-description-panel" inert>
      <div class="description-panel-inner">${descriptionField('new')}</div>
    </div>
  </div>`;
}

function showComposerDescription(open) {
  const trigger = stage.querySelector('.description-trigger');
  if (!trigger) return;
  trigger.setAttribute('aria-expanded', open);
  trigger.innerHTML = icon(open ? 'chevron' : 'plus') + `<span>${open ? 'Свернуть описание' : 'Добавить описание'}</span>`;
  const panel = stage.querySelector('#new-description-panel');
  panel.inert = !open;
  panel.toggleAttribute('data-open', open);
}

function periodControl() {
  return `<fieldset class="period-control">
    <legend class="sr-only">Период прогресса</legend>
    ${Object.entries(periods).map(([key, label]) => `<label>
      <input class="sr-only" type="radio" name="period" value="${key}" ${period === key ? 'checked' : ''}>
      <span>${label}</span>
    </label>`).join('')}
  </fieldset>`;
}

function sortControl() {
  return `<div class="sort-bar">
    <label class="sort-control"><span class="sr-only">Сортировка задач</span>${icon('sort')}
      <select name="sort">${Object.entries(sortModes).map(([key, label]) =>
        `<option value="${key}" ${sortMode === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
      ${icon('chevron')}
    </label>
  </div>`;
}

function mount() {
  stage.innerHTML = `<div class="shell sections">
    <aside class="sidebar">
      <div class="brand-line"><div class="brand"><span class="brand-icon">${icon('logo')}</span><span>Task<span class="brand-accent">line</span></span></div>
        <button type="button" class="plain icon-button theme-mobile" data-theme-toggle></button>
      </div>
      <nav class="filters" aria-label="Фильтры задач">
        ${Object.entries(filters).map(([key, label]) => `<button type="button" class="filter" data-filter="${key}">${icon(key)}${label}<span></span></button>`).join('')}
      </nav>
      <div class="sidebar-end">
        <div class="progress-box">
          <div class="progress-label"><strong>Прогресс</strong><output id="progress-label"></output></div>
          <div class="track" role="progressbar" aria-label="Прогресс по всем задачам" aria-valuemin="0" aria-valuemax="100"><span></span></div>
          ${periodControl()}
        </div>
        <button type="button" class="plain theme theme-desktop" data-theme-toggle></button>
      </div>
    </aside>
    <main class="workspace">
      <header class="heading"><h1 id="heading"></h1><p class="summary" id="summary"></p></header>
      <p id="storage-notice" class="storage-notice" role="status" hidden></p>
      <form class="composer" novalidate>
        ${fields('new')}
        <button class="primary" type="submit">${icon('plus')}Добавить</button>
        ${composerDescription()}
      </form>
      ${sortControl()}
      <div id="results" aria-labelledby="heading"></div>
      <div id="undo-stack" class="undo-stack" role="region" aria-label="Удалённые задачи" hidden></div>
    </main>
  </div>`;
  setTheme();
  showStorageIssue();
  render();
}

function pluralTasks(count) {
  const forms = { one: 'задача', few: 'задачи', many: 'задач', other: 'задачи' };
  return `${count} ${forms[taskPlural.select(count)]}`;
}

const taskTemplate = document.createElement('template');
taskTemplate.innerHTML = `<label class="check"><input type="checkbox"><span class="check-face">${icon('tick')}</span></label>
    <div class="task-copy"><div class="task-name"><p class="task-title" dir="auto"></p></div></div><span class="deadline"></span>
    <div class="actions">
      <button type="button" class="plain icon-button" data-action="edit" title="Редактировать">${icon('edit')}</button>
      <button type="button" class="plain icon-button delete" data-action="delete" title="Удалить">${icon('trash')}</button>
    </div>`;

function taskRow(task, today) {
  const row = document.createElement('li');
  row.className = `task${task.done ? ' done' : ''}`;
  row.dataset.id = task.id;
  if (editing === task.id) {
    row.innerHTML = `<form class="edit" novalidate>${fields('edit', true)}${descriptionField('edit')}
      <div class="edit-actions"><button class="plain" type="button" data-action="cancel">Отмена</button>
      <button class="primary" type="submit">Сохранить</button></div></form>`;
    const draft = drafts.get(task.id) ?? task;
    for (const field of ['title', 'date', 'description']) row.querySelector('[name=' + field + ']').value = draft[field];
    return row;
  }
  row.append(taskTemplate.content.cloneNode(true));
  row.querySelector('.task-title').textContent = task.title;
  if (task.description) {
    const descriptionId = 'task-description-' + task.id;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'plain note-toggle';
    trigger.dataset.action = 'description';
    trigger.setAttribute('aria-controls', descriptionId);
    trigger.innerHTML = icon('notes');
    const detail = document.createElement('p');
    detail.id = descriptionId;
    detail.className = 'task-description';
    detail.dir = 'auto';
    detail.textContent = task.description;
    setTaskDescription(trigger, detail, task.title, expandedDescriptions.has(task.id));
    row.querySelector('.task-name').append(trigger);
    row.querySelector('.task-copy').append(detail);
  }
  const check = row.querySelector('input');
  check.checked = task.done;
  check.setAttribute('aria-label', `${task.done ? 'Вернуть в активные' : 'Выполнить'}: ${task.title}`);
  row.querySelector('[data-action=edit]').setAttribute('aria-label', 'Редактировать: ' + task.title);
  row.querySelector('[data-action=delete]').setAttribute('aria-label', 'Удалить: ' + task.title);
  const deadline = row.querySelector('.deadline');
  if (!task.date) {
    deadline.innerHTML = '<span class="no-date" aria-label="Без срока">—</span>';
    return row;
  }
  const date = document.createElement('time');
  date.dateTime = task.date;
  date.textContent = shortDate.format(new Date(task.date + 'T12:00:00Z'));
  deadline.append(date);
  if (!task.done && task.date < today) {
    deadline.classList.add('late');
    const late = document.createElement('small');
    late.textContent = 'Просрочено';
    deadline.append(late);
  }
  return row;
}

function setTaskDescription(button, detail, title, open) {
  const action = open ? 'Свернуть описание' : 'Показать описание';
  button.setAttribute('aria-expanded', open);
  button.setAttribute('aria-label', action + ': ' + title);
  button.title = action;
  detail.hidden = !open;
}

function renderList() {
  const results = stage.querySelector('#results');
  const visible = tasks.filter((task) => filter === 'all' || task.done === (filter === 'done'));
  const today = localDate();
  if (!visible.length) {
    renderedRows.clear();
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = { all: 'Добавьте первую задачу.', active: 'Активных задач нет.', done: 'Завершённых задач пока нет.' }[filter];
    results.replaceChildren(empty);
    return;
  }
  const content = document.createDocumentFragment();
  const nextRows = new Map();
  const groups = [['Активные', visible.filter((task) => !task.done)],
    ['Завершённые', visible.filter((task) => task.done)]];
  for (const [title, items] of groups) {
    if (!items.length) continue;
    const section = document.createElement('section');
    section.className = 'group';
    if (filter === 'all') {
      const heading = document.createElement('h2');
      heading.className = 'group-title';
      heading.textContent = title + ' ';
      const count = document.createElement('span');
      count.textContent = items.length;
      heading.append(count);
      section.append(heading);
    }
    const list = document.createElement('ul');
    list.className = 'task-list group-body';
    items.sort((a, b) => compareTasks(a, b, sortMode));
    for (const task of items) {
      const cached = renderedRows.get(task.id);
      const isEditing = editing === task.id;
      const row = cached?.task === task && cached.today === today && cached.editing === isEditing ?
        cached.row : taskRow(task, today);
      list.append(row);
      nextRows.set(task.id, { task, row, today, editing: isEditing });
    }
    section.append(list);
    content.append(section);
  }
  results.replaceChildren(content);
  renderedRows = nextRows;
}

function renderSummary() {
  const done = tasks.filter((task) => task.done).length;
  const active = tasks.length - done;
  stage.querySelector('#heading').textContent = headings[filter];
  stage.querySelector('#summary').textContent = filter === 'all' ?
    `${pluralTasks(tasks.length)} · ${active} в работе` : pluralTasks(filter === 'active' ? active : done);
  renderProgress();
  const totals = { all: tasks.length, active, done };
  stage.querySelectorAll('[data-filter]').forEach((button) => {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', key === filter);
    button.querySelector('span').textContent = totals[key];
  });
}

function renderProgress() {
  const { done, total } = measureProgress(tasks, period);
  const ratio = total ? done / total : 0;
  stage.querySelector('#progress-label').textContent = `${done} из ${total}`;
  const progress = stage.querySelector('.track');
  progress.firstElementChild.style.transform = `scaleX(${ratio})`;
  progress.setAttribute('aria-label', `Прогресс · ${periods[period]}`);
  progress.setAttribute('aria-valuenow', Math.round(ratio * 100));
  progress.setAttribute('aria-valuetext', `Выполнено ${done} из ${total}`);
}

function render() {
  renderSummary();
  renderList();
}

function announce(text) {
  document.querySelector('#announcement').textContent = text;
}

function focusTask(id, selector) {
  const element = stage.querySelector(`[data-id="${id}"] ${selector}`) ??
    stage.querySelector('[data-filter][aria-pressed=true]');
  element.focus({ preventScroll: true });
}

function addUndoNotice(task) {
  const stack = stage.querySelector('#undo-stack');
  const notice = document.createElement('div');
  notice.className = 'undo';
  notice.dataset.removal = task.id;
  notice.innerHTML = `<span class="undo-copy">Задача удалена<strong dir="auto"></strong></span>
    <button type="button" class="plain" data-action="undo">Отменить</button>
    <button type="button" class="plain icon-button" data-action="dismiss">${icon('x')}</button>`;
  notice.querySelector('strong').textContent = task.title;
  notice.querySelector('[data-action=undo]').setAttribute('aria-label', 'Отменить удаление: ' + task.title);
  notice.querySelector('[data-action=dismiss]').setAttribute('aria-label', 'Закрыть сообщение: ' + task.title);
  stack.hidden = false;
  stack.append(notice);
  notice.querySelector('[data-action=undo]').focus();
}

function removeUndoNotice(notice) {
  const stack = notice.parentElement;
  const next = notice.nextElementSibling ?? notice.previousElementSibling;
  notice.remove();
  stack.hidden = !stack.children.length;
  return next?.querySelector('[data-action=undo]');
}

stage.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const row = button.closest('.task');
  const id = row?.dataset.id;
  const action = button.dataset.action;
  if (button.hasAttribute('data-theme-toggle')) {
    theme = theme === 'light' ? 'dark' : 'light';
    themePreference = theme;
    setTheme();
    persist();
  } else if (button.dataset.filter) {
    filter = button.dataset.filter;
    editing = null;
    render();
  } else if (action === 'composer-description') {
    showComposerDescription(button.getAttribute('aria-expanded') !== 'true');
  } else if (action === 'description') {
    const open = button.getAttribute('aria-expanded') !== 'true';
    if (open) expandedDescriptions.add(id);
    else expandedDescriptions.delete(id);
    setTaskDescription(button, row.querySelector('.task-description'),
      row.querySelector('.task-title').textContent, open);
  } else if (action === 'edit' || action === 'cancel') {
    if (action === 'cancel') drafts.delete(id);
    editing = action === 'edit' ? id : null;
    renderList();
    focusTask(id, action === 'edit' ? '[name=title]' : '[data-action=edit]');
  } else if (action === 'delete') {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    removals.set(id, task);
    tasks = tasks.filter((item) => item.id !== id);
    persist();
    render();
    addUndoNotice(task);
    announce('Задача удалена. Удаление можно отменить.');
  } else if (action === 'undo' || action === 'dismiss') {
    const notice = button.closest('[data-removal]');
    const task = removals.get(notice.dataset.removal);
    if (!task) return;
    removals.delete(task.id);
    const next = removeUndoNotice(notice);
    if (action === 'undo') {
      tasks = [task, ...tasks];
      persist();
      render();
      focusTask(task.id, '[data-action=delete]');
      announce('Задача восстановлена.');
    } else {
      expandedDescriptions.delete(task.id);
      drafts.delete(task.id);
      if (next) next.focus();
      else stage.querySelector('#new-title').focus({ preventScroll: true });
    }
  }
});

stage.addEventListener('change', (event) => {
  const input = event.target;
  if (input.form?.classList.contains('edit')) {
    drafts.set(input.form.closest('.task').dataset.id, formValues(input.form));
  }
  if (input.matches('input[name=period]:checked') && Object.hasOwn(periods, input.value)) {
    period = input.value;
    persist();
    renderProgress();
    return;
  }
  if (input.matches('select[name=sort]') && Object.hasOwn(sortModes, input.value)) {
    sortMode = input.value;
    persist();
    renderList();
    return;
  }
  if (!input.matches('input[type=checkbox]')) return;
  const id = input.closest('.task').dataset.id;
  const done = input.checked;
  const completedAt = done ? Date.now() : null;
  const source = tasks.find((task) => task.id === id);
  if (!source) return;
  const updated = { ...source, done, completedAt };
  tasks = tasks.map((task) => task === source ? updated : task);
  const cached = renderedRows.get(id);
  if (cached && filter === 'all') {
    const fresh = taskRow(updated, localDate());
    cached.row.className = fresh.className;
    cached.row.querySelector('.deadline').replaceWith(fresh.querySelector('.deadline'));
    input.setAttribute('aria-label', fresh.querySelector('input').getAttribute('aria-label'));
    cached.task = updated;
  }
  persist();
  render();
  focusTask(id, 'input');
  announce(done ? 'Задача выполнена.' : 'Задача снова активна.');
});

function formValues(form) {
  return { title: form.elements.title.value, date: form.elements.date.value,
    description: form.elements.description.value };
}

stage.addEventListener('input', (event) => {
  const input = event.target;
  const form = input.form;
  if (!form) return;
  if (form.classList.contains('edit')) drafts.set(form.closest('.task').dataset.id, formValues(form));
  if (input.name !== 'title' && input.name !== 'date') return;
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
  if (!form.querySelector('[aria-invalid=true]')) form.querySelector('.form-error').hidden = true;
});

function formError(form, field, message) {
  const error = form.querySelector('.form-error');
  inputValidity(form.elements.title, false);
  inputValidity(form.elements.date, false);
  error.textContent = message;
  error.hidden = false;
  inputValidity(field, true, error.id);
  field.focus();
}
function inputValidity(field, invalid, errorId) {
  if (invalid) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', errorId);
  } else {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

stage.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const values = formValues(form);
  values.title = values.title.trim();
  if (!values.title) {
    formError(form, form.elements.title, 'Введите название задачи.');
    return;
  }
  if (form.elements.date.validity.badInput || (values.date && !validDueDate(values.date))) {
    formError(form, form.elements.date, 'Введите корректную дату.');
    return;
  }
  if (!values.description.trim()) values.description = '';
  const id = form.closest('.task')?.dataset.id;
  if (id) {
    tasks = tasks.map((task) => task.id === id ? { ...task, ...values } : task);
    drafts.delete(id);
    editing = null;
  } else {
    tasks = [{ id: newTaskId(tasks, removals), ...values, done: false, createdAt: Date.now(), completedAt: null }, ...tasks];
    if (filter === 'done') filter = 'all';
    form.reset();
    inputValidity(form.elements.title, false);
    inputValidity(form.elements.date, false);
    form.querySelector('.form-error').hidden = true;
    showComposerDescription(false);
  }
  const saved = persist();
  render();
  announce(saved ? (id ? 'Изменения сохранены.' : 'Задача добавлена.') :
    (id ? 'Изменения доступны только в этой вкладке.' : 'Задача добавлена только в этой вкладке.'));
  if (id) focusTask(id, '[data-action=edit]');
  else form.elements.title.focus();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && event.target.closest('.edit')) {
    event.preventDefault();
    event.target.closest('.edit').querySelector('[data-action=cancel]').click();
  }
});

mount();
let periodTimer;
let displayedDate = localDate();
function refreshCalendar() {
  const now = new Date();
  const day = localDate(now);
  renderProgress();
  // Refresh overdue dates across midnight without replacing a focused editor.
  if (displayedDate !== day && !stage.querySelector('#results').contains(document.activeElement)) {
    displayedDate = day;
    renderList();
  }
  clearTimeout(periodTimer);
  now.setHours(24, 0, 0, 0);
  periodTimer = setTimeout(refreshCalendar, Math.max(1, now.getTime() - Date.now()));
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshCalendar();
});
stage.querySelector('#results').addEventListener('focusout', () => {
  queueMicrotask(() => {
    if (displayedDate !== localDate()) refreshCalendar();
  });
});
refreshCalendar();
