import assert from 'node:assert/strict';
import {todayTasks} from './lib/today-tasks';
import {parseDailyUpdate} from './lib/daily-updates';
import {workoutFor,mealsFor} from './lib/plan';
import {blankDay,stateSchema} from './lib/model';
assert.equal(parseDailyUpdate('I walked to the shop for 10 minutes, walked home for 5 minutes, and had two eggs.').walkingMinutes,15);
assert.equal(parseDailyUpdate('I walked for ten minutes and walked for five minutes.').walkingMinutes,15);
assert.equal(parseDailyUpdate('I drove for 20 minutes. I walked for 5 minutes.').walkingMinutes,5);
assert.equal(parseDailyUpdate('Tomorrow I will walk for 30 minutes.').walkingMinutes,0);
assert.equal(parseDailyUpdate('I walked to work for 0.5 hours.').walkingMinutes,30);
assert.ok(parseDailyUpdate('Walked for 10 minutes. I had two eggs and toast.').foodText.includes('two eggs'));
assert.equal(blankDay().journal.length,0);
for(let i=0;i<30;i++){
 const planned=mealsFor(i,2600);
 const unavailable=new Set(['yogurt','oats','apple','banana','vegetables']);
 assert.ok(planned.every(m=>m.ingredients.every(i=>!unavailable.has(i.key))),`Unlisted ingredient on day ${i+1}`);
 const calories=planned.reduce((n,m)=>n+m.kcal,0),protein=planned.reduce((n,m)=>n+m.protein,0);
 assert.ok(Math.abs(calories-2600)<=35,`Day ${i+1}: ${calories} kcal`);
 assert.ok(protein>=180,`Day ${i+1}: ${protein} g protein`);
 const w=workoutFor(i);
 assert.ok(w.exercises.length===0||w.exercises.length>=3&&w.exercises.length<=4);
 assert.ok(w.exercises.every(e=>e.load.length>0));
 assert.ok(w.exercises.reduce((s,e)=>s+e.sets,0)<=12);
}
assert.equal(workoutFor(0).exercises.find(e=>e.id==='lateral')?.load,'10 lb per hand');
assert.equal(workoutFor(0).exercises.find(e=>e.id==='pulldown')?.load,'70 lb on the stack');
assert.equal(workoutFor(0).exercises.find(e=>e.id==='row')?.load,'30 lb per hand');
console.log('Daily updates: walking sums, driving exclusion, planned-walk exclusion, food extraction, legacy defaults, and 30 days of simple workouts passed.');

const taskDay=blankDay();
const taskMeals=mealsFor(0,2600),taskWorkout=workoutFor(0);
let tasks=todayTasks(taskDay,taskMeals,taskWorkout);
assert.equal(tasks.find(t=>!t.done)?.id,'meal-pre');
taskDay.checks['meal-pre']=true;taskDay.checks.gym=true;
tasks=todayTasks(taskDay,taskMeals,taskWorkout);
assert.equal(tasks.find(t=>!t.done)?.id,'meal-breakfast');
assert.ok(tasks.find(t=>t.id==='gym')?.done);
assert.equal(tasks.filter(t=>t.kind==='mobility').length,1);
console.log('Compact tasks: date-specific completion, next-task ordering and grouped mobility passed.');
