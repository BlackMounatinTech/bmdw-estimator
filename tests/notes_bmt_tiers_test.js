'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const clone = value => JSON.parse(JSON.stringify(value));
const task = (key, period='2026-12-02', horizon='day') => ({id:'bmt-crm-' + horizon + '-' + period + '-' + key, source:'bmt-crm', text:'BMT: ' + key, done:false, bmt_priority:{key, period, horizon}, extra:{keep:true}});
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS:', name); }
for (const file of ['app.js','general.js']) {
 const source = fs.readFileSync('mickeys_notes/static/' + file, 'utf8');
 const block = source.slice(source.indexOf('// BMT tier completion:'), source.indexOf('// End BMT tier completion.'));
 const context = {}; vm.createContext(context); vm.runInContext(block, context);
 const set = (tasks, item, done) => context.setTaskDone(tasks, item, done, '2026-12-02');
 test(file + ': MAX checks MIN, undoing MAX keeps MIN, undoing MIN clears MAX immediately', () => {
  const tasks = ['main','main_max','support','support_max'].map(key => task(key));
  set(tasks, tasks[1], true); assert.deepEqual(tasks.map(item => item.done), [true,true,false,false]);
  set(tasks, tasks[1], false); assert.deepEqual(tasks.map(item => item.done), [true,false,false,false]);
  assert.equal(tasks[0].completed_on, '2026-12-02'); assert(!tasks[1].completed_on);
  set(tasks, tasks[1], true); set(tasks, tasks[0], false); assert.deepEqual(tasks.map(item => item.done), [false,false,false,false]);
  assert(!tasks[0].completed_on); assert(!tasks[1].completed_on);
  set(tasks, tasks[3], true); assert.deepEqual(tasks.map(item => item.done), [false,false,true,true]);
 });
 test(file + ': dates, horizons, invalid metadata and personal tasks stay isolated', () => {
  for (const mutate of [
   maximum => { maximum.id = 'personal'; }, maximum => { maximum.source = 'personal'; },
   maximum => { maximum.bmt_priority.key = 'other_max'; }, maximum => { maximum.bmt_priority.period = '2026-12-03'; },
   maximum => { maximum.bmt_priority.horizon = 'week'; maximum.bmt_priority.period = '2026-11-30'; },
   maximum => { maximum.bmt_priority.period = '2026-02-30'; },
   maximum => { maximum.bmt_priority.horizon = 'month'; maximum.bmt_priority.period = '2026-12-02'; }
  ]) {
   const minimum = task('main'), maximum = task('main_max'); mutate(maximum); const expected = clone(minimum);
   set([minimum,maximum], maximum, true); assert.deepEqual(minimum, expected);
  }
 });
 test(file + ': moved/absent partners are never created or changed outside this list', () => {
  const minimum = task('support'), maximum = task('support_max'), otherList = [minimum], before = clone(otherList), current = [maximum];
  set(current, maximum, true); assert.equal(current.length, 1); assert.deepEqual(otherList, before);
 });
 test(file + ': valid weekly/monthly pairs couple without losing existing completion metadata', () => {
  for (const [horizon,period] of [['week','2026-11-30'],['month','2026-12-01']]) {
   const minimum = task('main', period, horizon), maximum = task('main_max', period, horizon);
   minimum.done = true; minimum.completed_on = '2026-12-01'; const expected = clone(minimum);
   set([minimum,maximum], maximum, true); assert.deepEqual(minimum, expected); assert.equal(maximum.completed_on, '2026-12-02');
  }
 });
}
console.log('PASS:', passed, 'Notes tier UI checks');
