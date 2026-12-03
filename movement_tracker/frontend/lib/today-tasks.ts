import type {Day} from './model';
import {mobility,type Meal,type Workout} from './plan';
export type TodayTask={id:string;kind:'meal'|'gym'|'mobility'|'walk'|'checkin'|'sleep';title:string;subtitle:string;time:string;done:boolean;mealId?:string;order:number};
export function todayTasks(day:Day,meals:Meal[],workout:Workout):TodayTask[]{
 const list:TodayTask[]=meals.map(m=>({id:`meal-${m.id}`,kind:'meal',mealId:m.id,title:m.title.replace(/^Eat now · /,'').replace(/^./,c=>c.toUpperCase()),subtitle:`~${Math.round(m.kcal)} kcal`,time:m.time,done:!!day.checks[`meal-${m.id}`]||day.logs.some(l=>l.replaces===m.id),order:m.time==='NOW'?0:Number(m.time.slice(0,2))*60+Number(m.time.slice(3,5))}));
 list.push({id:'gym',kind:'gym',title:workout.exercises.length?workout.title:'Gym / recovery session',subtitle:day.completedTraining?'Session recorded':workout.exercises.length?`${workout.exercises.length} movements · ${workout.duration}`:workout.duration,time:day.completedTraining?'Earlier':'05:00',done:!!day.checks.gym,order:day.completedTraining?-1:300});
 list.push({id:'walk',kind:'walk',title:day.planOverride?'Optional easy walk':'Easy walk',subtitle:Math.max(0,workout.cardio-day.walkMinutes)>0?`${Math.max(0,workout.cardio-day.walkMinutes)} more min${day.planOverride?' if comfortable':''}`:`${day.walkMinutes} min recorded`,time:'17:30',done:!!day.checks.walk,order:1050});
 list.push({id:'mobility',kind:'mobility',title:'Gentle knee mobility',subtitle:'8–10 min · pain-free only',time:'18:45',done:mobility.every(m=>day.checks[`mob-${m.id}`]),order:1125});
 list.push({id:'end-check',kind:'checkin',title:'End-of-day check-in',subtitle:'Water · knees · energy · sleep',time:'20:00',done:!!day.checks['end-check'],order:1200});
 list.push({id:'sleep',kind:'sleep',title:'Wind down for bed',subtitle:'Make room for a full night’s sleep',time:'20:30',done:!!day.checks.sleep,order:1230});
 return list.sort((a,b)=>a.order-b.order);
}
