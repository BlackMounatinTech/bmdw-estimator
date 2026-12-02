'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise, resolve}; };
const dailySource = fs.readFileSync('mickeys_notes/static/app.js', 'utf8');
const daily = dailySource.slice(dailySource.indexOf('let refreshingCurrentDay = false;'), dailySource.indexOf('// Switch at the Mac/phone'));
const sharedSource = fs.readFileSync('mickeys_notes/static/general.js', 'utf8');
const shared = sharedSource.slice(sharedSource.indexOf('// Refresh completed-task archiving'));

function harness(kind = 'day', listKey = 'week') {
 const data = kind === 'day' ? {lists:[{id:'daily', tasks:[{id:'personal', text:'Personal', done:false}]}], draft:'Saved capture', note:'Keep note', habits:{historical:true}} : {tasks:[{id:'personal', text:'Personal', done:false}], draft:'Saved capture'};
 const latest = plain(data);
 (kind === 'day' ? latest.lists[0].tasks : latest.tasks).push({id:'bmt-crm-new', text:'BMT: New priority', done:false});
 const fields = {'#capture':{value:'Saved capture'}, '#day-page':{inert:false}, '#save-status':{textContent:'Saved'}, '#general-capture':{value:'Saved capture'}, '#general-page':{inert:false}};
 const check = {calls:0, renders:0, scrolls:[], gate:null, failure:false, response:{content:latest, revision:2}};
 const events = {}, intervals = [];
 const context = {
  APP_BASE:'/notes', base:'/notes', listApi:'/notes/api/lists/' + listKey, listKey,
  currentDay:'2026-12-02', navigation:1, revision:1, state:plain(data), content:plain(data),
  dirty:false, saving:null, movingTask:false, rollingDay:false, listening:false, keepListening:false,
  $:selector => fields[selector], renderTasks:() => { check.renders++; }, render:() => { check.renders++; },
  document:{hidden:false, activeElement:null, addEventListener:(name, callback) => { (events['document:' + name] ||= []).push(callback); }},
  window:{scrollX:12, scrollY:340, scrollTo:(x,y) => { check.scrolls.push([x,y]); }, addEventListener:(name, callback) => { (events[name] ||= []).push(callback); }},
  setInterval:(callback, delay) => { intervals.push({callback, delay}); },
  fetch:async (url, options) => {
   check.calls++; check.url = url; check.options = options;
   if (check.gate) await check.gate.promise;
   if (check.failure) throw Error('Offline');
   return {ok:true, json:async () => plain(check.response)};
  }
 };
 vm.createContext(context); vm.runInContext(kind === 'day' ? daily : shared, context);
 const refresh = () => kind === 'day' ? context.refreshCurrentDay() : context.refreshPriorities();
 return {context, check, fields, events, intervals, data, latest, refresh};
}

let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS:', name); }
(async () => {
 await test('clean Today/Tomorrow date refresh picks up tasks while preserving capture and scroll', async () => {
  for (const day of ['2026-12-02','2026-12-03']) {
   const h = harness(); h.context.currentDay = day; await h.refresh();
   assert.equal(h.check.url, '/notes/api/days/' + day); assert.equal(h.check.options.cache, 'no-store');
   assert.equal(h.context.revision, 2); assert.deepEqual(plain(h.context.state), h.latest);
   assert.equal(h.fields['#capture'].value, 'Saved capture'); assert.deepEqual(h.check.scrolls, [[12,340]]);
   assert(h.intervals.some(item => item.delay === 60000)); assert(h.events.focus); assert(h.events['document:visibilitychange']);
  }
 });
 await test('active typing, saves, dictation, moves, midnight navigation and hidden views do not poll', async () => {
  for (const field of ['dirty','saving','movingTask','rollingDay','listening','keepListening']) {
   const h = harness(); h.context[field] = true; await h.refresh(); assert.equal(h.check.calls, 0, field);
  }
  for (const kind of ['day','list']) {
   let h = harness(kind); h.context.document.hidden = true; await h.refresh(); assert.equal(h.check.calls, 0);
   h = harness(kind); h.context.document.activeElement = {tagName:'TEXTAREA'}; await h.refresh(); assert.equal(h.check.calls, 0);
  }
 });
 await test('typing that starts during a daily fetch is not replaced by its response', async () => {
  const h = harness(); h.check.gate = deferred(); const pending = h.refresh();
  h.context.dirty = true; h.context.state.draft = 'New unsaved capture'; h.fields['#capture'].value = 'New unsaved capture';
  h.check.gate.resolve(); await pending;
  assert.equal(h.context.revision, 1); assert.equal(h.check.renders, 0); assert.equal(h.fields['#capture'].value, 'New unsaved capture');
 });
 await test('daily responses from an older navigation or revision cannot replace current state', async () => {
  for (const field of ['currentDay','navigation','revision']) {
   const h = harness(); h.check.gate = deferred(); const pending = h.refresh();
   h.context[field] = field === 'currentDay' ? '2026-12-03' : 10;
   h.check.gate.resolve(); await pending; assert.equal(h.check.renders, 0, field);
  }
 });
 await test('other-tab capture changes, unchanged revisions and network errors preserve visible state', async () => {
  for (const kind of ['day','list']) for (const mode of ['draft','same','offline']) {
   const h = harness(kind);
   if (mode === 'draft') h.check.response.content.draft = 'Other-tab draft';
   if (mode === 'same') h.check.response.revision = 1;
   if (mode === 'offline') { h.check.failure = true; h.fields['#save-status'].textContent = 'Not saved'; }
   await h.refresh(); assert.equal(h.check.renders, 0); assert.equal(h.context.revision, 1);
   assert.equal(h.fields[kind === 'day' ? '#capture' : '#general-capture'].value, 'Saved capture');
   if (mode === 'offline') assert.equal(h.fields['#save-status'].textContent, 'Not saved');
  }
 });
 await test('overlapping focus and interval refreshes share one in-flight read', async () => {
  for (const kind of ['day','list']) {
   const h = harness(kind); h.check.gate = deferred(); const pending = h.refresh();
   await h.refresh(); assert.equal(h.check.calls, 1); h.check.gate.resolve(); await pending;
   assert.equal(h.context.revision, 2); assert.equal(h.check.renders, 1);
  }
 });
 await test('week and month clean refreshes keep capture and scroll, with no broad periodic list refresh', async () => {
  for (const key of ['week','month']) {
   const h = harness('list', key); await h.refresh(); assert.equal(h.context.revision, 2);
   assert.deepEqual(plain(h.context.content), h.latest); assert.equal(h.fields['#general-capture'].value, 'Saved capture'); assert.deepEqual(h.check.scrolls, [[12,340]]);
  }
  for (const key of ['quarter','unfinished','bday','business']) { const h = harness('list', key); await h.refresh(); assert.equal(h.check.calls, 0); }
 });
 await test('shared-list fetch rechecks editing and revision guards after awaiting the response', async () => {
  for (const field of ['dirty','saving','movingTask','listening','keepListening','revision']) {
   const h = harness('list'); h.check.gate = deferred(); const pending = h.refresh();
   h.context[field] = field === 'revision' ? 3 : true; h.check.gate.resolve(); await pending; assert.equal(h.check.renders, 0, field);
  }
 });
 await test('existing midnight refresh uses the same safe path instead of reinitializing over new typing', async () => {
  const h = harness('list', 'unfinished'); vm.runInContext("queueDay = 'previous local day'", h.context);
  h.check.gate = deferred(); const pending = h.context.refreshUnfinished(); assert.equal(h.check.calls, 1);
  h.context.dirty = true; h.fields['#general-capture'].value = 'Typing during midnight fetch';
  h.check.gate.resolve(); await pending;
  assert.equal(h.context.revision, 1); assert.equal(h.check.renders, 0); assert.equal(h.fields['#general-capture'].value, 'Typing during midnight fetch');
 });
 await test('a midnight fetch skipped during typing retries after saving, including unchanged valid replies', async () => {
  const h = harness('list', 'unfinished'); vm.runInContext("queueDay = 'previous local day'", h.context);
  h.check.gate = deferred(); const pending = h.context.refreshUnfinished();
  h.context.dirty = true; h.fields['#general-capture'].value = 'Capture being typed';
  h.check.gate.resolve(); await pending;
  assert.equal(vm.runInContext('queueDay', h.context), 'previous local day', 'A skipped response must not consume the midnight refresh');
  h.context.dirty = false; h.context.revision = 2; h.context.content.draft = 'Capture being typed';
  h.check.response.content.draft = 'Capture being typed'; h.check.response.revision = 3; h.check.gate = null;
  await h.context.refreshUnfinished();
  assert.equal(h.check.calls, 2); assert.equal(h.check.renders, 1); assert.equal(h.context.revision, 3);
  assert.equal(h.fields['#general-capture'].value, 'Capture being typed');
  assert.equal(vm.runInContext('queueDay', h.context), new Date().toDateString());
  vm.runInContext("queueDay = 'previous local day'", h.context);
  await h.context.refreshUnfinished();
  assert.equal(h.check.calls, 3); assert.equal(h.check.renders, 1, 'Unchanged valid responses need no render');
  assert.equal(vm.runInContext('queueDay', h.context), new Date().toDateString());
 });
 console.log('PASS:', passed, 'Notes passive-refresh checks');
})().catch(error => { console.error(error); process.exitCode = 1; });
