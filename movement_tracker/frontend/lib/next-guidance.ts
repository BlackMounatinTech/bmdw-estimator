import type {Day} from './model';
import type {Meal,Workout} from './plan';
import type {TodayTask} from './today-tasks';
export type Guidance={status:string;title:string;instruction:string;task?:TodayTask;allowComplete:boolean;action:'task'|'checkin'|'today'|'log';actionLabel:string;nextTime?:string};
export function localClock(now:Date){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return {date:`${p.year}-${p.month}-${p.day}`,minutes:Number(p.hour)*60+Number(p.minute),label:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',hour:'numeric',minute:'2-digit'}).format(now)};
}
export function nextGuidance({day,tasks,workout,meals,selectedDate,liveDate,minutes}:{day:Day;tasks:TodayTask[];workout:Workout;meals:Meal[];selectedDate:string;liveDate:string;minutes:number}):Guidance{
 const pending=tasks.filter(t=>!t.done),trainingDone=!!day.completedTraining||!!day.checks.gym;
 if(selectedDate<liveDate)return {status:'SAVED DAY',title:'You’re viewing a past day',instruction:'Open Today for live instructions; this date’s record is in Log.',allowComplete:false,action:'today',actionLabel:'Open Today'};
 if(selectedDate>liveDate)return {status:'PLANNED DAY',title:pending[0]?.title??'Plan complete',instruction:'This is a future plan. Live instructions are on Today.',task:pending[0],allowComplete:false,action:pending[0]?'task':'today',actionLabel:pending[0]?'View planned task':'Open Today'};
 const checkin=tasks.find(t=>t.kind==='checkin')!,sleep=tasks.find(t=>t.kind==='sleep')!,walk=tasks.find(t=>t.kind==='walk')!,gym=tasks.find(t=>t.kind==='gym')!,mobility=tasks.find(t=>t.kind==='mobility')!;
 // Evening routines take precedence over trying to catch up on an unlogged morning session.
 if(minutes>=1200&&!checkin.done)return {status:'RIGHT NOW',title:'Do your end-of-day check-in',instruction:'Record water, knees, energy and sleep, then wind down.',task:checkin,allowComplete:false,action:'task',actionLabel:'Open check-in'};
 if(minutes>=1230&&!sleep.done)return {status:'RIGHT NOW',title:'Wind down for bed',instruction:'Wind down for a full night’s sleep. Add any unlogged food in Log.',task:sleep,allowComplete:true,action:'task',actionLabel:'Bedtime details'};
 const mealTasks=tasks.filter(t=>t.kind==='meal').sort((a,b)=>a.order-b.order);
 const latestDue=mealTasks.filter(t=>t.order<=minutes).at(-1);
 if(latestDue&&!latestDue.done&&!(latestDue.mealId==='snack'&&minutes-latestDue.order>45)){
  const meal=meals.find(m=>m.id===latestDue.mealId)!;
  return {status:'RIGHT NOW',title:meal.id==='snack'?`Snack if you’re hungry: ${latestDue.title}`:`Eat: ${latestDue.title}`,instruction:'Follow the portions below; if you already ate, log it instead.',task:latestDue,allowComplete:true,action:'task',actionLabel:'Open meal'};
 }
 const pain=day.kneeMode||day.pain>=4;
 const walkRemaining=Math.max(0,workout.cardio-day.walkMinutes);
 const nextMeal=mealTasks.find(t=>!t.done&&t.order>minutes);
 const nextTime=nextMeal?.time;
 if(pain)return {status:'RECOVERY',title:'Give your knees a break',instruction:'Skip walking and painful exercises for now. Update your knee check-in.',allowComplete:false,action:'checkin',actionLabel:'Update knee check-in',nextTime};
 if(!trainingDone&&workout.exercises.length>0&&minutes>=300&&minutes<660&&!gym.done)return {status:'RIGHT NOW',title:'Do today’s gym session',instruction:`${workout.exercises.length} movements. Warm up first; open Workout below for sets and weights. Record any session already done.`,task:gym,allowComplete:true,action:'task',actionLabel:'Open workout'};
 if(!walk.done&&walkRemaining>0&&((minutes>=750&&minutes<870)||(minutes>=1050&&minutes<1170))){
  const duration=Math.min(10,walkRemaining);
  return {status:day.planOverride?'OPTIONAL NOW':'RIGHT NOW',title:`Take a ${duration}-minute easy walk`,instruction:trainingDone?'Lifting is done. Walk on flat ground only if knees and back feel comfortable; stop if it hurts.':'Flat ground, easy pace. Stop if it hurts; these minutes count toward today’s total.',task:walk,allowComplete:false,action:'task',actionLabel:'Log walking minutes',nextTime};
 }
 if(minutes>=1125&&!mobility.done)return {status:'RIGHT NOW',title:'Do gentle knee mobility',instruction:'8–10 minutes in a comfortable range. Skip movements that hurt.',task:mobility,allowComplete:true,action:'task',actionLabel:'Open mobility'};
 if(!pending.length)return {status:'FINISHED',title:'You’re done for today',instruction:'No extra workout needed. Your completed activity is saved in the Log.',allowComplete:false,action:'log',actionLabel:'View day log'};
 if(nextMeal)return {status:'FOR NOW',title:trainingDone?'Recover for now':'Next meal is scheduled',instruction:`${trainingDone?'No more lifting today. ':''}${walkRemaining===0?'Walking is covered. ':''}Next meal at ${nextMeal.time}: ${nextMeal.title}.`,task:nextMeal,allowComplete:false,action:'task',actionLabel:'View next meal',nextTime};
 return {status:'FOR NOW',title:trainingDone?'Keep the rest of today easy':'Follow your next scheduled step',instruction:trainingDone?'Training is done. Keep it easy; check in at 20:00 and wind down.':'No hard session is due now. Record any completed training in Workout; check in at 20:00.',allowComplete:false,action:'checkin',actionLabel:'Open check-in'};
}
