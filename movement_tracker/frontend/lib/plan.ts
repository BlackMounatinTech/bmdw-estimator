import { type Macros, type Day, type FoodLog, sum, rounded } from "./model";
export type Food = Macros & {name:string;unit:string;portion:string;buy?:boolean};
const f=(name:string,unit:string,portion:string,kcal:number,protein:number,carbs:number,fat:number,fiber=0,buy=false):Food=>({name,unit,portion,kcal,protein,carbs,fat,fiber,buy});
// Rounded household-portion estimates. Brands, cuts and preparation vary; package labels take priority.
export const foods: Record<string,Food> = {
  egg:f("Egg","egg","large egg",78,6,1,5), bread:f("Bread","slice","standard slice",100,4,18,1.5,2),
  milk:f("Milk","cup","250 mL; assumes 2%",125,9,12,5), honey:f("Honey","tsp","level teaspoon",22,0,6,0),
  nutella:f("Nutella","tsp","level teaspoon",35,0.5,4,2), pb:f("Peanut butter","tbsp","level tablespoon",100,4,4,8,1),
  chicken:f("Chicken breast","palm","generous cooked palm, about 100 g; skinless",170,31,0,4),
  rice:f("Rice","cup","cooked, level measuring cup",210,4,46,0.5,1), peas:f("Peas","cup","cooked",135,8,24,0.5,8),
  beef:f("Lean ground beef","palm","cooked palm, about 100 g; drained",230,27,0,13),
  steak:f("Lean beef steak","palm","cooked palm, about 100 g; trim visible fat",225,28,0,12),
  potato:f("Potato","potato","medium, about a fist; skin on",170,4,37,0,4),
  bokchoy:f("Bok choy","cup","cooked",25,2,4,0,2), blueberries:f("Blueberries","cup","frozen, unsweetened",85,1,21,0.5,4),
  oil:f("Olive oil","tsp","level teaspoon; count cooking oil",40,0,0,4.5),
  yogurt:f("Plain Greek yogurt","cup","0–2%; check tub label",150,25,10,2,0,true),
  banana:f("Banana","banana","medium",110,1,28,0,3,true), apple:f("Apple","apple","medium",100,0,26,0,4,true),
  oats:f("Oats","half-cup","½ cup dry",160,5,28,3,4,true), vegetables:f("Mixed vegetables","cup","plain frozen, cooked",65,3,12,0.5,4,true),
  sardines:f("Sardines in water","can","drained 100–120 g can; label varies",190,24,0,10),
  pasta:f("Pasta","cup","cooked, level cup",220,8,43,1.5,3), parmesan:f("Parmesan","tbsp","level tablespoon",25,2,0,2),
  cheese:f("Cheese","slice","thin 20 g slice; about two thumbs",80,5,0,7), bacon:f("Bacon","slice","cooked standard slice",50,3,0,4),
  ramen:f("Buldak ramen","packet","whole prepared packet; label varies",560,12,85,19,3),
  mrnoodles:f("Mr. Noodles","packet","whole packet; label varies",390,8,54,15,2),
  kd:f("Kraft Dinner","cup","prepared with milk/butter as label; varies",360,11,50,13,2),
  soup:f("Chunky steak & potato soup","cup","250 mL; check exact can",180,10,23,5,3),
  sriracha:f("Sriracha","tsp","teaspoon",5,0,1,0), coffee:f("Black coffee / plain tea","cup","no sugar, milk or cream",2,0,0,0),
  hashbrowns:f("Hash browns","cup","restaurant-style fried, estimated",350,4,40,20,4),
};
export type Ingredient = {key:string;qty:number};
export type Meal = Macros & {id:string;time:string;title:string;ingredients:Ingredient[];prep:string};
export const portion=(i:Ingredient)=>{
  const food=foods[i.key], n=Number(i.qty.toFixed(2));
  if(["egg","potato","apple","banana"].includes(food.unit))return `${n} ${food.name.toLowerCase()}${n===1?"":"s"}`;
  const unit=["tsp","tbsp","half-cup"].includes(food.unit)?food.unit:food.unit+(n===1?"":"s");
  return `${n} ${unit} ${food.name.toLowerCase()}`;
};
export const ingredientMacros=(i:Ingredient):Macros=>({kcal:foods[i.key].kcal*i.qty,protein:foods[i.key].protein*i.qty,carbs:foods[i.key].carbs*i.qty,fat:foods[i.key].fat*i.qty,fiber:foods[i.key].fiber*i.qty});
const meal=(id:string,time:string,title:string,items:[string,number][],prep:string):Meal=>{const ingredients=items.map(([key,qty])=>({key,qty}));return {...rounded(sum(ingredients.map(ingredientMacros))),id,time,title,ingredients,prep};};
const breakfasts = [
  ()=>meal("breakfast","06:15","Eggs, toast & blueberries",[["egg",2],["bread",2],["milk",1],["blueberries",0.5]],"Scramble in a non-stick pan. Milk on the side; berries thaw overnight. Add any cooking oil separately."),
  ()=>meal("breakfast","06:15","Blueberry oats & eggs",[["oats",1],["milk",1],["blueberries",1],["egg",2]],"Cook oats in milk; add berries. Boil or poach the eggs."),
  ()=>meal("breakfast","06:15","Egg & cheese toast",[["egg",2],["bread",2],["cheese",1],["blueberries",0.5],["milk",0.5]],"Toast bread; top with eggs and a thin cheese slice. Berries and milk alongside."),
  ()=>meal("breakfast","06:15","Bacon breakfast plate",[["egg",2],["bacon",2],["bread",2],["milk",0.5],["blueberries",0.5]],"Bake bacon, drain it; poach the eggs. Include all extras if you eat out."),
];
const lunches = [
  ()=>meal("lunch","12:00","Chicken, rice & peas",[["chicken",2],["rice",1],["peas",1],["oil",1],["sriracha",1]],"Batch-cook chicken and rice. Heat peas; finish with measured oil and Sriracha."),
  ()=>meal("lunch","12:00","Beef & rice bowl",[["beef",1.5],["rice",1],["peas",1],["bokchoy",1],["sriracha",1]],"Drain lean beef well; serve over rice with cooked greens and peas."),
  ()=>meal("lunch","12:00","Sardine & chicken rice bowl",[["sardines",1],["chicken",1],["rice",1],["vegetables",1],["oil",1]],"Drain sardines. Combine with pre-cooked chicken, rice and vegetables. No extra oil beyond the teaspoon."),
  ()=>meal("lunch","12:00","Chicken noodle bowl",[["chicken",2],["ramen",0.5],["peas",0.5],["bokchoy",2]],"Use half the noodle packet and half the sauce, split before cooking. Add chicken and vegetables. Save the other half; label calories vary."),
  ()=>meal("lunch","12:00","Steak & potato lunch",[["steak",1.5],["potato",1.5],["peas",0.5],["oil",1]],"Trim steak. Bake potatoes; measure the oil. Add peas."),
];
const dinners = [
  ()=>meal("dinner","18:00","Steak, potatoes & greens",[["steak",1.5],["potato",1],["bokchoy",2],["oil",1]],"Grill steak, bake the potato and sauté greens using only the measured oil."),
  ()=>meal("dinner","18:00","Chicken parmesan pasta",[["chicken",1.5],["pasta",1.25],["vegetables",1],["parmesan",2],["oil",1]],"Toss cooked pasta with chicken, vegetables and Parmesan. Count sauce separately if added."),
  ()=>meal("dinner","18:00","Beef, peas & baked potato",[["beef",1.5],["potato",1],["peas",1],["bokchoy",1]],"Top a baked potato with drained beef; serve peas and greens on the side."),
  ()=>meal("dinner","18:00","Chicken & rice skillet",[["chicken",2],["rice",1],["bokchoy",2],["oil",1]],"Warm pre-cooked chicken and rice; fold in greens. Keep oil to a measured teaspoon."),
  ()=>meal("dinner","18:00","Soup, chicken & toast",[["soup",1.5],["chicken",1.5],["bread",2],["vegetables",1]],"Heat soup and chicken thoroughly; add vegetables. Check whether the can contains two servings."),
  ()=>meal("dinner","18:00","Kraft Dinner, upgraded",[["kd",1],["chicken",1.5],["peas",1]],"Measure one cup of prepared KD, including the label’s milk/butter, then add chicken and peas."),
];
// Ten different menus rotate over the month; workouts progress independently.
const menus=[[0,0,0],[1,1,1],[2,2,3],[0,3,2],[3,4,1],[1,0,4],[2,1,5],[0,2,2],[1,3,0],[2,4,3]];
export function mealsFor(index:number,target:number):Meal[] {
  const [b,l,d]=menus[((index%10)+10)%10];
  const pre=meal("pre","04:40","Quick pre-gym toast",[["bread",1],["nutella",1],["honey",1]],"One slice, one LEVEL teaspoon each of Nutella and honey. Water and optional black coffee. On recovery days, have this at breakfast instead.");
  const breakfast=breakfasts[b](), lunch=lunches[l](), dinner=dinners[d]();
  const snack=meal("snack","15:30","Yogurt, berries & peanut butter",[["yogurt",1],["blueberries",1],["pb",1]],"Plain Greek yogurt, frozen berries and a level tablespoon of peanut butter. Use the tub’s label if different.");
  const evening=meal("evening","19:30","Milk & fruit",[["milk",0.5],["apple",1]],"Milk plus an apple. Keep this if you’re hungry after dinner; it is included in the day’s plan.");
  const base=[pre,breakfast,lunch,snack,dinner,evening];
  // Adjust starch in household increments; keep the protein portions intact.
  let delta=target-sum(base).kcal;
  if(delta< -25) {
    for(const key of ["rice","pasta","potato","bread","pb"]) {
      for(let mi=2;mi<base.length;mi++) {
        const current=base[mi], item=current.ingredients.find(i=>i.key===key);
        if(!item)continue;
        const minimum=key==="pb"?0.5:key==="bread"?1:0.25;
        const step=key==="bread"?0.5:0.25;
        let qty=item.qty;
        while(delta< -25 && qty-step>=minimum) {qty-=step;delta+=foods[key].kcal*step;}
        if(qty!==item.qty) {
          const ingredients=current.ingredients.map(i=>i===item?{...i,qty}:i);
          base[mi]={...current,ingredients,...rounded(sum(ingredients.map(ingredientMacros))),prep:current.prep+" Use the adjusted portion shown above for today’s target."};
        }
      }
    }
  }
  delta=target-sum(base).kcal;
  if(delta>25) {
    const qty=Math.round(delta/52.5)/4;
    const current=base[2],existing=current.ingredients.find(i=>i.key==="rice");
    const ingredients=existing?current.ingredients.map(i=>i===existing?{...i,qty:i.qty+qty}:i):[...current.ingredients,{key:"rice",qty}];
    base[2]={...current,ingredients,...rounded(sum(ingredients.map(ingredientMacros))),prep:current.prep+" Use the cooked rice portion shown to balance today’s food target."};
  }
  return base;
}
export function intake(day:Day,meals:Meal[]) {
  return rounded(sum([...meals.filter(m=>day.checks[`meal-${m.id}`]&&!day.logs.some(l=>l.replaces===m.id)).map(m=>day.mealIntakes[m.id]??m),...day.logs]));
}
export type Exercise={id:string;name:string;sets:number;reps:string;rest:number;load:string;cue:string};
const e=(id:string,name:string,sets:number,reps:string,rest:number,load:string,cue:string):Exercise=>({id,name,sets,reps,rest,load,cue});
export type Workout={title:string;tag:string;duration:string;exercises:Exercise[];cardio:number;note:string};
const sessions:Workout[]=[
 {title:"Upper body · push & pull",tag:"STRENGTH A",duration:"55–65 min",cardio:20,note:"Leave 2–3 clean reps in reserve. Superset accessories only if your breathing has settled.",exercises:[
 e("bench","Dumbbell bench press",3,"8–10",120,"25–40 lb / hand, or lighter","Feet stable; controlled lower, no bouncing."),
 e("row","Chest-supported dumbbell row",3,"10–12",90,"20–35 lb / hand, or lighter","Support the chest; elbows toward hips."),
 e("pulldown","Lat pulldown",3,"10–12",90,"50–80 lb stack, or lighter","Different machines vary. Pull to upper chest without swinging."),
 e("press","Seated dumbbell shoulder press",2,"8–10",90,"15–25 lb / hand, or lighter","Back supported; stop before form changes."),
 e("lateral","Lateral raise",2,"12–15",60,"5–12 lb / hand","Soft elbows; no momentum."),
 e("deadbug","Dead bug",2,"6–8 / side",45,"Bodyweight","Slow exhale, low back stable; comfortable knee position.") ]},
 {title:"Deadlift & posterior chain",tag:"STRENGTH B",duration:"55–65 min",cardio:15,note:"Warm up with 3–4 progressively heavier practice sets. No maxes. Elevate the bar if setup requires painful knee bending.",exercises:[
 e("deadlift","Deadlift from comfortable height",3,"5",180,"65–95 lb total to assess, then calibrate","Example only: use a lighter bar or high handles if needed. Brace, bar close, stop with 3 reps in reserve. No pain."),
 e("bridge","Glute bridge",3,"10–12",90,"Bodyweight; optional 10–25 lb","Choose a foot position that keeps knees comfortable; do not force bend."),
 e("curl","Standing hamstring curl",2,"10 / side",60,"Bodyweight","Hold support; bend only through a comfortable range."),
 e("calf","Supported calf raise",3,"12–15",60,"Bodyweight","Two legs; slow lower; hold a rail."),
 e("pallof","Standing Pallof press",2,"10 / side",60,"10–20 lb cable, or light band","Brace gently; resist rotation without twisting the knees.") ]},
 {title:"Easy engine & mobility",tag:"ACTIVE RECOVERY",duration:"30–40 min",cardio:30,note:"Comfortable flat walking, split into 10-minute blocks if preferred. You should be able to speak full sentences. No running while symptoms are unresolved.",exercises:[]},
 {title:"Upper body · build & carry",tag:"STRENGTH C",duration:"50–60 min",cardio:20,note:"Challenge the muscles, keep your form. The optional evening session is an easy walk, not a second lifting session.",exercises:[
 e("incline","Incline dumbbell press",3,"8–12",120,"20–35 lb / hand, or lighter","Use a modest bench incline; slow lower."),
 e("cable-row","Seated cable row",3,"10–12",90,"40–70 lb stack, or lighter","Sit tall; no leaning backward to finish a rep."),
 e("facepull","Cable face pull",2,"12–15",60,"10–25 lb stack","Light, controlled; elbows comfortable."),
 e("bicep","Dumbbell curl",2,"10–12",60,"10–20 lb / hand","Keep upper arms still."),
 e("tricep","Triceps pressdown",2,"10–12",60,"15–30 lb stack","Elbows still; controlled return."),
 e("carry","Farmer carry",3,"30 sec",60,"20–35 lb / hand, or lighter","Flat clear path; short comfortable strides; no limping.") ]},
 {title:"Hinge, stability & control",tag:"STRENGTH D",duration:"45–55 min",cardio:15,note:"Comfortable range beats depth. A shallow sit-to-stand is optional; skip it if it causes any knee pain.",exercises:[
 e("rdl","Dumbbell Romanian deadlift",3,"8–10",120,"15–30 lb / hand, or lighter","Hips back, slight soft knees. Stop the descent before back rounds."),
 e("stand","High-box sit-to-stand · optional",2,"6–8",90,"Bodyweight, supported","Use a high firm bench/rail, shallow pain-free bend. Omit if sore or uncertain; do not chase depth."),
 e("abduct","Standing hip abduction",2,"12 / side",60,"Bodyweight or light band","Hold rail; move leg to side without leaning."),
 e("calf2","Supported calf raise",2,"12–15",60,"Bodyweight","Two legs; comfortable range."),
 e("core","Standing cable anti-rotation hold",3,"20 sec / side",60,"Light band / 10 lb cable","Soft knees, upright posture; no loaded twisting.") ]},
 {title:"Long easy walk",tag:"OUTSIDE DAY",duration:"40–50 min",cardio:40,note:"Choose flat terrain this month; descents and uneven hikes can flare knees. Split into 2–3 walks. Reduce to your usual pain-free amount if this is a jump in volume.",exercises:[]},
 {title:"Recover & reset",tag:"RECOVERY",duration:"20–30 min",cardio:20,note:"Easy movement, meal prep, and an early night. No make-up workouts or punishment cardio.",exercises:[]},
];
export function workoutFor(index:number,kneeMode=false):Workout {
  const week=Math.min(4,Math.floor(index/7)+1), s=sessions[((index%7)+7)%7];
  if(kneeMode) return {title:"Knee flare · reduced day",tag:"ADAPTED",duration:"20–35 min",cardio:0,note:"Skip painful lower-body work and walking today. If otherwise well, do seated upper-body exercises below at an easy effort. With new swelling, locking, giving way or inability to bear weight, stop and seek care.",exercises:sessions[0].exercises.slice(0,3).map(x=>({...x,sets:2,load:"Light; at least 4 reps in reserve"}))};
  return {...s,cardio:week===1?Math.max(10,s.cardio-5):week===4?Math.max(10,s.cardio-5):s.cardio,exercises:s.exercises.map(x=>({...x,sets:week===1?Math.min(2,x.sets):week===4?Math.max(1,x.sets-1):x.sets}))};
}
export const mobility=[
 {id:"warm",name:"Easy warm-up",detail:"3–5 min flat walking, only if comfortable. A bike is optional only if its pedalling range is pain-free."},
 {id:"slides",name:"Gentle heel slides",detail:"1 × 8 each side. Lying on your back, slide a heel toward you only to a comfortable point. Never force the bend or sit back on your heels."},
 {id:"quad",name:"Quad sets",detail:"1 × 8 each side, hold 5 sec. Leg supported and comfortably straight; gently tighten the front thigh. No pressure into pain."},
 {id:"ankle",name:"Ankle pumps + calf stretch",detail:"10 ankle pumps, then 2 × 20 sec gentle calf stretch each side with support. No knee pain or bouncing."},
];
export const weekNotes=["Establish your baseline. Two sets on most lifts; at least 3 reps in reserve. Learn which ranges feel good during and the next morning.","Build consistency. Use the full listed sets; keep 2–3 reps in reserve. Only increase if last session and next morning were symptom-free.","Progress carefully. When every set reaches the top of its rep range with 2–3 reps left, add 2.5–5 lb per dumbbell or 5–10 lb total next time. Otherwise repeat.","Consolidate. Reduce sets and keep the same or lighter load. Finish feeling better, not exhausted. Days 29–30 repeat the first two sessions at week-four volume."];
export const shopping=[
 {id:"yogurt",name:"Plain Greek yogurt",amount:"About 2 kg / week",why:"High-protein afternoon snack. Choose plain, 0–2%."},
 {id:"fruit",name:"Apples + bananas",amount:"7 apples; bananas optional",why:"Fibre, quick carbs, easy portable food."},
 {id:"oats",name:"Rolled oats",amount:"One small bag",why:"Breakfast variety and fibre. Swap for your bread if you prefer."},
 {id:"veg",name:"Plain frozen mixed vegetables",amount:"1–2 large bags / week",why:"More vegetable variety alongside peas and bok choy."},
 {id:"bread",name:"Whole-grain bread · next restock",amount:"Use your current bread first",why:"Choose a higher-fibre option next time; log the package calories."},
 {id:"cups",name:"Measuring cups + spoons",amount:"One set, if you don’t have them",why:"Much more reliable than guessing honey, oil, peanut butter and rice."},
 {id:"tape",name:"Soft measuring tape",amount:"One; string + ruler also works",why:"Weekly waist tracking without a bodyweight scale."},
 {id:"physio",name:"Book a knee assessment",amount:"Physio or clinician",why:"Limited range and multi-day flares deserve an assessment before deeper loading or returning to running."},
];
export const sources=[
 {title:"CDC · steady weight loss",url:"https://www.cdc.gov/healthy-weight-growth/losing-weight/index.html",note:"General guidance favours gradual loss; your 300–500 kcal target is more modest than a rapid cut."},
 {title:"NIDDK · Body Weight Planner",url:"https://www.niddk.nih.gov/bwp",note:"Maintenance depends on age, sex and activity. All targets here are starting estimates."},
 {title:"ISSN · protein and exercise",url:"https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/",note:"The 180 g goal is about 2 g/kg at 200 lb, to support resistance training."},
 {title:"AAOS · knee conditioning",url:"https://orthoinfo.aaos.org/en/recovery/knee-conditioning-program/",note:"Warm up, use comfortable movement and stop exercises that cause pain. This tracker is not a diagnosis or individual rehab prescription."},
 {title:"NHS · knee pain and warning signs",url:"https://www.nhs.uk/symptoms/knee-pain/",note:"New marked swelling, locking, giving way, redness/fever or inability to bear weight needs prompt medical assessment."},
 {title:"Dairy Queen Canada · nutrition",url:"https://www.dairyqueen.com/en-ca/nutrition/food-treats/",note:"Medium SKOR Blizzard: 840 kcal, 17 g protein, 122 g carbs, 38 g fat. Canadian listing checked December 3, 2026; other sizes and recipes vary."},
];
