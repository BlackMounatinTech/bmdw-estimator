const base = document.querySelector('meta[name=app-base]').content;
const listKey = document.querySelector('meta[name=list-key]').content;
const listApi = base + '/api/lists/' + listKey;
let movingTask = false;
const $ = selector => document.querySelector(selector);
let content = {tasks: [], draft: ''}, revision = 0, dirty = false, saving = null, failed = false, timer;
function element(tag, props = {}, ...children) {
  const node = document.createElement(tag); Object.assign(node, props); node.append(...children); return node;
}
function error(message) { $('#error').textContent = message; $('#error').hidden = false; }
function changed() {
  dirty = true; $('#save-status').textContent = 'Unsaved'; clearTimeout(timer); timer = setTimeout(save, 450);
}
async function save() {
  clearTimeout(timer);
  if (saving) { await saving; if (dirty && !failed) return save(); return; }
  if (!dirty) return;
  dirty = false; failed = false; $('#save-status').textContent = 'Saving…';
  const body = JSON.stringify({content, revision});
  saving = (async () => {
    try {
      const response = await fetch(listApi, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': $('meta[name=csrf]').content}, body});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Could not save your list.');
      revision = data.revision; $('#save-status').textContent = dirty ? 'Unsaved' : 'Saved'; $('#error').hidden = true;
    } catch (e) {
      dirty = true; failed = true; $('#save-status').textContent = 'Not saved';
      error(e.message + ' Your changes are still here.');
      const retry = element('button', {type: 'button', textContent: 'Retry', onclick: save}); $('#error').append(retry);
    } finally { saving = null; }
  })();
  await saving; if (dirty && !failed) return save();
}
function orderedTasks(tasks) { return [...tasks.filter(t => !t.done), ...tasks.filter(t => t.done)]; }
// BMT tier completion: a stretch MAX includes its paired MIN in this list only.
function bmtTier(task) {
  if (!task || typeof task.id !== 'string' || !task.id.startsWith('bmt-crm-') || task.source !== 'bmt-crm') return null;
  const meta = task.bmt_priority;
  if (!meta || !['main','main_max','support','support_max'].includes(meta.key)
      || !['day','week','month'].includes(meta.horizon) || typeof meta.period !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.period)) return null;
  const day = new Date(meta.period + 'T12:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== meta.period
      || (meta.horizon === 'week' && day.getUTCDay() !== 1) || (meta.horizon === 'month' && day.getUTCDate() !== 1)) return null;
  return {horizon:meta.horizon, period:meta.period, family:meta.key.replace(/_max$/, ''), max:meta.key.endsWith('_max')};
}
function setTaskDone(tasks, task, done, completedOn) {
  const set = (item, value) => {
    if (value) { if (!item.done || !item.completed_on) item.completed_on = completedOn; }
    else { delete item.completed_on; delete item.completion_date_unknown; }
    item.done = value;
  };
  set(task, done);
  const tier = bmtTier(task);
  if (!tier || (tier.max ? !done : done)) return;
  const partners = tasks.filter(item => {
    const other = bmtTier(item);
    return other && other.max !== tier.max && other.horizon === tier.horizon && other.period === tier.period && other.family === tier.family;
  });
  if (partners.length === 1) set(partners[0], done);
}
// End BMT tier completion.

// BMT call-goal choice: one checkbox and one independently selectable target.
function bmtChoice(task) {
  if (!task || typeof task.id !== 'string' || !task.id.startsWith('bmt-crm-') || task.source !== 'bmt-crm') return null;
  const meta = task.bmt_priority;
  if (!meta || meta.key !== 'call_goal' || !['day','week','month'].includes(meta.horizon)
      || typeof meta.period !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.period)
      || !Array.isArray(meta.options) || !meta.options.length || meta.options.length > 3) return null;
  const day = new Date(meta.period + 'T12:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== meta.period
      || (meta.horizon === 'week' && day.getUTCDay() !== 1) || (meta.horizon === 'month' && day.getUTCDate() !== 1)) return null;
  const seen = new Set();
  for (const option of meta.options) {
    if (!option || !['minimum','standard','maximum'].includes(option.key) || seen.has(option.key)
        || typeof option.text !== 'string' || !option.text.length || option.text.length > 500
        || [option.calls,option.bookings_low,option.bookings_high].some(number => !Number.isInteger(number))
        || !(0 <= option.bookings_low && option.bookings_low <= option.bookings_high && option.bookings_high <= option.calls && option.calls <= 3100000)) return null;
    seen.add(option.key);
  }
  return seen.has(meta.selected_option) ? meta : null;
}
function callGoalControl(row, task, text, checkbox, onChange) {
  const meta = bmtChoice(task); if (!meta) return null;
  const control = document.createElement('div'), select = document.createElement('select');
  control.className = 'task-choice'; row.className += ' has-call-goal';
  select.setAttribute('aria-label', 'Choose call goal');
  const titles = {minimum:'Minimum', standard:'Standard', maximum:'Maximum'};
  for (const option of meta.options) {
    const node = document.createElement('option'); node.value = option.key; node.textContent = titles[option.key]; select.append(node);
  }
  select.value = meta.selected_option;
  select.onclick = event => event.stopPropagation();
  select.onpointerdown = event => event.stopPropagation();
  select.onchange = () => {
    const current = bmtChoice(task), selected = current?.options.find(option => option.key === select.value);
    if (!selected || current.selected_option === selected.key) return;
    current.selected_option = selected.key; task.text = selected.text; text.textContent = selected.text;
    if (task.done) { task.done = false; delete task.completed_on; delete task.completion_date_unknown; checkbox.checked = false; }
    checkbox.setAttribute('aria-label', 'Complete ' + task.text);
    onChange();
  };
  control.append(select); return control;
}
// End BMT call-goal choice.

function toggleTask(task, done) {
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  setTaskDone(content.tasks, task, done, today);
  content.tasks = content.tasks.filter(t => t.id !== task.id);
  if (done) content.tasks.push(task); else content.tasks.unshift(task);
  changed(); render();
}
async function moveListTask(task, target) {
  if (movingTask) return;
  movingTask = true; $('#general-page').inert = true;
  try {
    keepListening = false;
    if (speech && listening) speech.stop();
    await save(); if (dirty) return;
    const response = await fetch(base + '/api/tasks/move', {
      method: 'PUT', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': $('meta[name=csrf]').content},
      body: JSON.stringify({task_id: task.id, revision, source: {list: listKey}, target}),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Could not move this task.');
    content = data.content; revision = data.revision; render();
    $('#voice-status').textContent = 'Task moved.'; $('#save-status').textContent = 'Saved'; $('#error').hidden = true;
  } catch (e) { error(e.message + ' Refresh before trying again.'); }
  finally { movingTask = false; $('#general-page').inert = false; }
}
function render() {
  const root = $('#general-tasks'); root.replaceChildren();
  content.tasks = orderedTasks(content.tasks);
  for (const task of content.tasks) {
    const check = element('input', {type: 'checkbox', checked: task.done});
    check.setAttribute('aria-label', 'Complete ' + task.text); check.onchange = () => toggleTask(task, check.checked);
    const text = element('span', {className: 'task-text', textContent: task.text});
    const remove = element('button', {type: 'button', className: 'remove', textContent: '×', onclick: () => {
      if (!window.confirm('Confirm delete?\n\n' + task.text)) return;
      content.tasks = content.tasks.filter(t => t.id !== task.id); changed(); render();
    }});
    remove.setAttribute('aria-label', 'Remove ' + task.text);
    const row = element('div', {className: 'task' + (task.done ? ' done' : '')}, element('label', {className: 'task-toggle'}, check, text), remove);
    row.dataset.taskId = task.id;
    const choice = callGoalControl(row, task, text, check, () => { changed(); render(); });
    if (choice) row.append(choice);
    taskMoveActions(row, task, listKey, target => moveListTask(task, target));
    row.prepend(taskDragHandle(row, root, ids => {
      const byId = new Map(content.tasks.map(t => [t.id, t]));
      content.tasks = orderedTasks(ids.map(id => byId.get(id))); changed(); render();
    }));
    root.append(row);
  }
  if (!content.tasks.length) root.append(element('p', {className: 'empty', textContent: 'Add anything you need to get done.'}));
  $('#general-progress').textContent = content.tasks.length ? `${content.tasks.filter(t => t.done).length}/${content.tasks.length} done` : '';
}
function addTasks() {
  const items = $('#general-capture').value.split(/\r?\n|[,;!?]|\.(?=\s|$)|\b(?:new\s+line|and\s+then|then)\b/gi).map(t => t.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
  if (!items.length) return;
  // Each addition goes above earlier tasks. Numbers are ordinary task text here.
  for (const text of items) content.tasks.unshift({id: crypto.randomUUID(), text: text[0].toUpperCase() + text.slice(1), done: false});
  content.draft = ''; $('#general-capture').value = ''; changed(); render();
}
$('#general-add').onclick = addTasks;
$('#general-capture').oninput = e => { content.draft = e.target.value; changed(); };
$('#general-capture').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addTasks(); } };
let speech, listening = false, keepListening = false;
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Speech) {
  speech = new Speech(); speech.lang = 'en-CA'; speech.continuous = false; speech.interimResults = false;
  speech.onstart = () => { listening = true; $('#general-dictate').textContent = '■ Stop'; $('#general-dictate').classList.add('listening'); $('#voice-status').textContent = 'Listening. Pause between tasks.'; };
  speech.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
      const field = $('#general-capture'); field.value += (field.value ? '\n' : '') + e.results[i][0].transcript;
      content.draft = field.value; changed();
    }
  };
  speech.onend = () => {
    if (keepListening) { try { speech.start(); return; } catch (_) {} }
    listening = false; keepListening = false; $('#general-dictate').textContent = '🎙 Dictate'; $('#general-dictate').classList.remove('listening');
  };
  speech.onerror = e => { if (['aborted', 'no-speech'].includes(e.error)) return; keepListening = false; $('#voice-status').textContent = 'Use your keyboard’s microphone, or type your tasks.'; };
  $('#general-dictate').onclick = () => { if (listening) { keepListening = false; speech.stop(); } else { keepListening = true; try { speech.start(); } catch (_) { keepListening = false; } } };
} else $('#general-dictate').hidden = true;
// Finish autosaves before switching between the day view and this shared list.
for (const link of document.querySelectorAll('header a')) link.onclick = async e => {
  e.preventDefault(); keepListening = false;
  if (speech && listening) speech.stop();
  await save(); if (!dirty) location.href = link.href;
};
window.addEventListener('beforeunload', e => { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) save(); });
async function init() {
  try {
    const response = await fetch(listApi);
    if (!response.ok) throw Error('Could not load your list. Refresh to try again.');
    const data = await response.json(); content = data.content; revision = data.revision;
    $('#general-capture').value = content.draft || ''; render(); $('#save-status').textContent = 'Saved'; $('#general-page').inert = false;
  } catch (e) { error(e.message); }
}
init();

// Refresh completed-task archiving and the overdue daily queue after midnight or returning to the app.
let queueDay = new Date().toDateString(), refreshingQueue = false;
async function refreshUnfinished() {
  if (refreshingQueue || movingTask || saving || dirty || listening) return;
  const today = new Date().toDateString();
  if (today === queueDay) return;
  refreshingQueue = true;
  try { if (await refreshPriorities(true)) queueDay = today; } finally { refreshingQueue = false; }
}
setInterval(refreshUnfinished, 15000);
window.addEventListener('focus', refreshUnfinished);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshUnfinished(); });

// Shared week/month lists do not change their period automatically. Refresh clean
// views for incoming BMT tasks, preserving capture text and pending manual edits.
let refreshingPriorities = false;
function idleForPriorityRefresh(midnight = false) {
  const active = document.activeElement;
  return (midnight || ['week', 'month'].includes(listKey)) && !dirty && !saving && !movingTask && (!refreshingQueue || midnight)
    && !listening && !keepListening && !document.hidden && !$('#general-page').inert
    && !(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
}
async function refreshPriorities(midnight = false) {
  if (refreshingPriorities || !idleForPriorityRefresh(midnight)) return false;
  const beforeRevision = revision, draft = content.draft || '', capture = $('#general-capture').value;
  refreshingPriorities = true;
  try {
    const response = await fetch(listApi, {cache: 'no-store'});
    if (!response.ok) return false;
    const data = await response.json();
    if (!idleForPriorityRefresh(midnight) || revision !== beforeRevision
        || (data.content.draft || '') !== draft || $('#general-capture').value !== capture) return false;
    if (data.revision === revision) return true;
    const x = window.scrollX, y = window.scrollY;
    content = data.content; revision = data.revision;
    render(); window.scrollTo(x, y); $('#save-status').textContent = 'Saved';
    return true;
  } catch (_) { return false; /* Keep the current document and manual save/retry state. */ }
  finally { refreshingPriorities = false; }
}
setInterval(refreshPriorities, 60000);
window.addEventListener('focus', () => refreshPriorities());
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshPriorities(); });
