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
  onion:f("White onion","onion","medium onion, about 110 g",45,1,10,0,2),
  garlic:f("Garlic","clove","garlic clove, about 3 g",5,0.2,1,0,0.1),
  yogurt:f("Plain Greek yogurt","cup","0–2%; check tub label",150,25,10,2,0,true),
  banana:f("Banana","banana","medium",110,1,28,0,3,true), apple:f("Apple","apple","medium",100,0,26,0,4,true),
  oats:f("Oats","half-cup","½ cup dry",160,5,28,3,4,true), vegetables:f("Mixed vegetables","cup","plain frozen, cooked",65,3,12,0.5,4,true),
  sardines:f("Sardines in water","can","drained 100–120 g can; label varies",190,24,0,10),
  pasta:f("Pasta","cup","cooked, level cup",220,8,43,1.5,3), parmesan:f("Parmesan","tbsp","level tablespoon",25,2,0,2),
  cheese:f("Cheese","slice","thin 20 g slice; about two thumbs",80,5,0,7), bacon:f("Bacon","slice","cooked standard slice",50,3,0,4),
  ramen:f("Buldak ramen","packet","whole prepared packet; label varies",560,12,85,19,3),
  mrnoodles:f("Mr. Noodles","packet","whole packet; label varies",390,8,54,15,2),
  kd:f("Kraft Dinner","cup","prepared with your milk, no butter; estimate varies",360,11,50,13,2),
  soup:f("Chunky steak & potato soup","cup","250 mL; check exact can",180,10,23,5,3),
  sriracha:f("Sriracha","tsp","teaspoon",5,0,1,0), coffee:f("Black coffee / plain tea","cup","no sugar, milk or cream",2,0,0,0),
  hashbrowns:f("Hash browns","cup","restaurant-style fried, estimated",350,4,40,20,4),
};
export type Ingredient = {key:string;qty:number};
export type Meal = Macros & {id:string;time:string;title:string;ingredients:Ingredient[];prep:string};
export const portion=(i:Ingredient)=>{
  const food=foods[i.key], n=Number(i.qty.toFixed(2));
  if(i.key==="onion")return `${n} medium white onion${n>1?"s":""}`;
  if(["egg","potato","apple","banana"].includes(food.unit))return `${n} ${food.name.toLowerCase()}${n===1?"":"s"}`;
  const unit=["tsp","tbsp","half-cup"].includes(food.unit)?food.unit:food.unit+(n===1?"":"s");
  return `${n} ${unit} ${food.name.toLowerCase()}`;
};
export const ingredientMacros=(i:Ingredient):Macros=>({kcal:foods[i.key].kcal*i.qty,protein:foods[i.key].protein*i.qty,carbs:foods[i.key].carbs*i.qty,fat:foods[i.key].fat*i.qty,fiber:foods[i.key].fiber*i.qty});
const meal=(id:string,time:string,title:string,items:[string,number][],prep:string):Meal=>{
  const main=id==="lunch"||id==="dinner";
  const ingredients=items.map(([key,qty])=>({key,qty}));
  if(main)ingredients.push({key:"onion",qty:0.5},{key:"garlic",qty:1});
  const aromatics=" Use half a medium white onion and one garlic clove. Soften the onion in a splash of water or the oil already listed; stir in the garlic near the end. These portions are included in the calories. Log any additional oil or butter.";
  return {...rounded(sum(ingredients.map(ingredientMacros))),id,time,title,ingredients,prep:prep+(main?aromatics:"")};
};
const breakfasts = [
  ()=>meal("breakfast","06:15","Eggs, toast & blueberries",[["egg",2],["bread",2],["milk",1],["blueberries",0.5]],"Scramble in a non-stick pan. Milk on the side; berries thaw overnight. Add any cooking oil separately."),
  ()=>meal("breakfast","06:15","Eggs, blueberry toast & milk",[["bread",2],["milk",1],["blueberries",1],["egg",2]],"Toast your existing bread; serve with blueberries, milk and boiled or poached eggs. No oats or additional groceries needed."),
  ()=>meal("breakfast","06:15","Egg & cheese toast",[["egg",2],["bread",2],["cheese",1],["blueberries",0.5],["milk",0.5]],"Toast bread; top with eggs and a thin cheese slice. Berries and milk alongside."),
  ()=>meal("breakfast","06:15","Bacon breakfast plate",[["egg",2],["bacon",2],["bread",2],["milk",0.5],["blueberries",0.5]],"Bake bacon, drain it; poach the eggs. Include all extras if you eat out."),
];
const lunches = [
  ()=>meal("lunch","12:00","Chicken, rice & peas",[["chicken",2],["rice",1],["peas",1],["oil",1],["sriracha",1]],"Batch-cook chicken and rice. Heat peas; finish with measured oil and Sriracha."),
  ()=>meal("lunch","12:00","Beef & rice bowl",[["beef",1.5],["rice",1],["peas",1],["bokchoy",1],["sriracha",1]],"Drain lean beef well; serve over rice with cooked greens and peas."),
  ()=>meal("lunch","12:00","Sardine & chicken rice bowl",[["sardines",1],["chicken",1],["rice",1],["bokchoy",2],["oil",1]],"Drain sardines. Combine with pre-cooked chicken, rice and bok choy. No extra oil beyond the teaspoon."),
  ()=>meal("lunch","12:00","Chicken noodle bowl",[["chicken",2],["ramen",0.5],["peas",0.5],["bokchoy",2]],"Use half the noodle packet and half the sauce, split before cooking. Add chicken and vegetables. Save the other half; label calories vary."),
  ()=>meal("lunch","12:00","Steak & potato lunch",[["steak",1.5],["potato",1.5],["peas",0.5],["oil",1]],"Trim steak. Bake potatoes; measure the oil. Add peas."),
];
const dinners = [
  ()=>meal("dinner","18:00","Steak, potatoes & greens",[["steak",1.5],["potato",1],["bokchoy",2],["oil",1]],"Grill steak, bake the potato and sauté greens using only the measured oil."),
  ()=>meal("dinner","18:00","Chicken parmesan pasta",[["chicken",1.5],["pasta",1.25],["bokchoy",2],["parmesan",2],["oil",1]],"Toss cooked pasta with chicken, bok choy and Parmesan. Count sauce separately if added."),
  ()=>meal("dinner","18:00","Beef, peas & baked potato",[["beef",1.5],["potato",1],["peas",1],["bokchoy",1]],"Top a baked potato with drained beef; serve peas and greens on the side."),
  ()=>meal("dinner","18:00","Chicken & rice skillet",[["chicken",2],["rice",1],["bokchoy",2],["oil",1]],"Warm pre-cooked chicken and rice; fold in greens. Keep oil to a measured teaspoon."),
  ()=>meal("dinner","18:00","Soup, chicken & toast",[["soup",1.5],["chicken",1.5],["bread",2],["bokchoy",2]],"Heat soup and chicken thoroughly; add bok choy. Check whether the can contains two servings."),
  ()=>meal("dinner","18:00","Kraft Dinner, upgraded",[["kd",1],["chicken",1.5],["peas",1]],"Make KD using your milk and omit butter. Measure one cup prepared, then add chicken and peas. The estimate is conservative; use the package and actual milk amounts if available. Log any olive oil separately if you add it."),
];
// Ten different menus rotate over the month; workouts progress independently.
const menus=[[0,0,0],[1,1,1],[2,2,3],[0,3,2],[3,4,1],[1,0,4],[2,1,5],[0,2,2],[1,3,0],[2,4,3]];
export function mealsFor(index:number,target:number):Meal[] {
  const [b,l,d]=menus[((index%10)+10)%10];
  const pre=meal("pre","04:40","Quick pre-gym toast",[["bread",1],["nutella",1],["honey",1]],"One slice, one LEVEL teaspoon each of Nutella and honey. Water and optional black coffee. On recovery days, have this at breakfast instead.");
  const breakfast=breakfasts[b](), lunch=lunches[l](), dinner=dinners[d]();
  const snack=[
 ()=>meal("snack","15:30","Chicken toast & blueberries",[["chicken",1],["bread",1],["blueberries",0.5]],"One cooked palm of chicken on a slice of your bread, with half a cup of frozen blueberries. Use pre-cooked chicken; log any added spreads."),
 ()=>meal("snack","15:30","Eggs, milk & blueberries",[["egg",2],["milk",0.5],["blueberries",0.5]],"Two boiled or poached eggs, half a cup of your milk and half a cup of frozen blueberries. No yogurt required."),
 ()=>meal("snack","15:30","Sardine toast & blueberries",[["sardines",1],["bread",1],["blueberries",0.5]],"One drained can of your sardines in springwater on one slice of bread, with half a cup of blueberries. Use the can label if different."),
 ][((index%3)+3)%3]();
  const evening=meal("evening","19:30","Milk & blueberries",[["milk",0.5],["blueberries",0.5]],"Half a cup of your milk and half a cup of frozen blueberries. This snack is included in the day’s plan; no apples or new food needed.");
  const base=[pre,breakfast,lunch,snack,dinner,evening];
  // Keep the protein goal using existing pantry proteins, before balancing starch.
  if(sum(base).protein<180){
    const current=base[2], key=current.ingredients.some(i=>i.key==="chicken")?"chicken":current.ingredients.some(i=>i.key==="beef")?"beef":"steak";
    let added=0;
    while(sum(base).protein<180 && added<2){
      added+=0.25;
      const ingredients=current.ingredients.map(i=>i.key===key?{...i,qty:i.qty+added}:i);
      base[2]={...current,ingredients,...rounded(sum(ingredients.map(ingredientMacros))),prep:current.prep+" Use the protein portion shown above to meet today’s protein goal with your existing groceries."};
    }
  }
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
export function eatenItems(day:Day,meals:Meal[]):FoodLog[] {
 const planned=meals.filter(m=>day.checks[`meal-${m.id}`]&&!day.logs.some(l=>l.replaces===m.id)).map(m=>{
  const recorded=day.mealIntakes[m.id]??m;
  return {id:`planned-${m.id}`,name:'name' in recorded?recorded.name:m.title,kcal:recorded.kcal,protein:recorded.protein,carbs:recorded.carbs,fat:recorded.fat,fiber:recorded.fiber,source:'source' in recorded?recorded.source:'Planned portion estimate'};
 });
 return [...planned,...day.logs];
}
export function intake(day:Day,meals:Meal[]) {
 return rounded(sum(eatenItems(day,meals)));
}
export type Exercise={id:string;name:string;sets:number;reps:string;rest:number;load:string;cue:string};
const e=(id:string,name:string,sets:number,reps:string,rest:number,load:string,cue:string):Exercise=>({id,name,sets,reps,rest,load,cue});
export type Workout={title:string;tag:string;duration:string;exercises:Exercise[];cardio:number;note:string};
const sessions:Workout[]=[
 {title:"Upper body · chest, back & shoulders",tag:"UPPER A",duration:"35–45 min",cardio:20,note:"Four movements. Finish all sets of one lift before the next. Chest and back first, lateral raises last; presses and pulls also train your arms.",exercises:[
 e("bench","Dumbbell bench press",3,"8–10",120,"30 lb per hand","Chest + triceps. Feet stable; lower under control."),
 e("row","Chest-supported dumbbell row",3,"10–12",90,"30 lb per hand","Back + biceps. Chest supported; pull elbows toward hips."),
 e("pulldown","Lat pulldown",3,"10–12",90,"70 lb on the stack","Lats + biceps. Machine stacks differ; no swinging."),
 e("lateral","Lateral raise",2,"12–15",60,"10 lb per hand","Side shoulders. No swinging; lower to 5 lb if you shrug or lose control.") ]},
 {title:"Lower body · deadlift & glutes",tag:"LOWER A",duration:"30–40 min",cardio:15,note:"Three movements. Warm up with light practice sets before deadlifts. Use a raised bar or high handles if the setup requires painful knee bending.",exercises:[
 e("deadlift","Deadlift from comfortable height",3,"5",180,"95 lb total, including the bar","Posterior chain. Assess with 45–65 lb first; only use 95 lb if pain-free and you have 3 clean reps left. No maxes."),
 e("bridge","Glute bridge",3,"10–12",90,"Bodyweight to start","Glutes. Choose a knee-comfortable foot position. Add a 10–25 lb dumbbell only after comfortable bodyweight sets."),
 e("calf","Supported calf raise",3,"12–15",60,"Bodyweight, both legs","Calves. Hold a rail; slow lower; stay in a comfortable range.") ]},
 {title:"Easy walk & mobility",tag:"ACTIVE RECOVERY",duration:"25–35 min",cardio:30,note:"Comfortable flat walking, split into short blocks. No lifting today. You should be able to speak full sentences.",exercises:[]},
 {title:"Upper body · press, row & shoulders",tag:"UPPER B",duration:"30–40 min",cardio:20,note:"Three movements. Incline press, one row, one shoulder press. Chest, back and shoulders get a second weekly exposure; arms work during the presses and row.",exercises:[
 e("incline","Incline dumbbell press",3,"8–10",120,"30 lb per hand","Upper chest + triceps. Modest incline; control the lowering."),
 e("cable-row","Seated cable row",3,"10–12",90,"60 lb on the stack","Back + biceps. Stay tall; do not lean backward to finish."),
 e("press","Seated dumbbell shoulder press",2,"8–10",90,"20 lb per hand","Shoulders + triceps. Back supported; no arching or grinding.") ]},
 {title:"Lower body · hinge, control & core",tag:"LOWER B",duration:"25–35 min",cardio:15,note:"Three movements. Keep the sit-to-stand shallow and optional while your knees are being assessed. Comfortable control matters more than depth.",exercises:[
 e("rdl","Dumbbell Romanian deadlift",3,"8–10",120,"25 lb per hand","Hamstrings + glutes. Hips back, soft knees; stop before your back rounds."),
 e("stand","High-box sit-to-stand · optional",2,"6–8",90,"Bodyweight with support","Quads + glutes. High firm bench, rail support and shallow pain-free range. Skip if painful."),
 e("core","Standing cable anti-rotation hold",3,"20 sec / side",60,"10 lb cable or light band","Core. Soft knees; hold steady without twisting.") ]},
 {title:"Long easy walk",tag:"OUTSIDE DAY",duration:"35–45 min",cardio:40,note:"Flat terrain, comfortable pace. Split into 2–3 walks; use your usual pain-free volume if this is a jump.",exercises:[]},
 {title:"Recover & reset",tag:"REST & RESET",duration:"15–25 min",cardio:20,note:"Easy movement and meal prep. No make-up lifting or punishment cardio.",exercises:[]},
];
export function workoutFor(index:number,kneeMode=false):Workout {
 const week=Math.min(4,Math.floor(index/7)+1),s=sessions[((index%7)+7)%7];
 if(kneeMode)return {title:"Knee flare · reduced upper body",tag:"ADAPTED",duration:"20–30 min",cardio:0,note:"Skip painful lower-body work. If otherwise well, these seated/supported lifts are optional at easy effort. New swelling, locking or giving way needs assessment.",exercises:sessions[0].exercises.slice(0,3).map(x=>({...x,sets:2,load:"Use less than the suggested start; 4 reps in reserve"}))};
 return {...s,cardio:week===1||week===4?Math.max(10,s.cardio-5):s.cardio,exercises:s.exercises.map(x=>({...x,sets:week===1?Math.min(2,x.sets):week===4?Math.max(1,x.sets-1):x.sets}))};
}
export const mobility=[
 {id:"warm",name:"Easy warm-up",detail:"3–5 min flat walking, only if comfortable. A bike is optional only if its pedalling range is pain-free."},
 {id:"slides",name:"Gentle heel slides",detail:"1 × 8 each side. Lying on your back, slide a heel toward you only to a comfortable point. Never force the bend or sit back on your heels."},
 {id:"quad",name:"Quad sets",detail:"1 × 8 each side, hold 5 sec. Leg supported and comfortably straight; gently tighten the front thigh. No pressure into pain."},
 {id:"ankle",name:"Ankle pumps + calf stretch",detail:"10 ankle pumps, then 2 × 20 sec gentle calf stretch each side with support. No knee pain or bouncing."},
];
export const weekNotes=["Establish your baseline. Two sets on most lifts; at least 3 reps in reserve. Learn which ranges feel good during and the next morning.","Build consistency. Use the full listed sets; keep 2–3 reps in reserve. Only increase if last session and next morning were symptom-free.","Progress carefully. When every set reaches the top of its rep range with 2–3 reps left, add 2.5–5 lb per dumbbell or 5–10 lb total next time. Otherwise repeat.","Consolidate. Reduce sets and keep the same or lighter load. Finish feeling better, not exhausted. Days 29–30 repeat the first two sessions at week-four volume."];
export const shopping=[
 {id:"protein-restock",name:"Chicken, eggs, beef or sardines · only if running low",amount:"Optional restock of foods you already listed",why:"The meal plan uses your existing groceries. No Greek yogurt or new protein foods required."},
 {id:"produce-restock",name:"Peas, bok choy & frozen blueberries · when needed",amount:"Use what you already have first",why:"These are the vegetables and fruit used in the plan. No apples, bananas or mixed-vegetable purchases required."},
 {id:"bread",name:"Your usual bread, milk, rice or potatoes · when needed",amount:"Restock only as supplies run low",why:"Use your existing brands and their package labels. No oats or special products required."},
 {id:"cups",name:"Measuring cups + spoons · optional",amount:"Only if you don’t have them",why:"Useful for rice, milk, honey, oil and spreads when you don’t have a food scale."},
 {id:"tape",name:"Measuring tape · optional",amount:"String + ruler also works",why:"For a weekly waist check without a bodyweight scale."},
 {id:"physio",name:"Knee assessment",amount:"Physio or clinician",why:"An assessment can guide the recurring knee range limitation and loading."},
];
export const sources=[
 {title:"ACSM · 2026 resistance training guidance",url:"https://acsm.org/resistance-training-guidelines-update-2026/",note:"Consistency and progressive work on major muscle groups matter more than complex exercise menus. This app uses a repeatable upper/lower split, 3–4 movements per lifting day and recovery days. Starting weights are estimates, not prescriptions based on bodyweight."},
 {title:"CDC · steady weight loss",url:"https://www.cdc.gov/healthy-weight-growth/losing-weight/index.html",note:"General guidance favours gradual loss; your 300–500 kcal target is more modest than a rapid cut."},
 {title:"NIDDK · Body Weight Planner",url:"https://www.niddk.nih.gov/bwp",note:"Maintenance depends on age, sex and activity. All targets here are starting estimates."},
 {title:"ISSN · protein and exercise",url:"https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/",note:"The 180 g goal is about 2 g/kg at 200 lb, to support resistance training."},
 {title:"AAOS · knee conditioning",url:"https://orthoinfo.aaos.org/en/recovery/knee-conditioning-program/",note:"Warm up, use comfortable movement and stop exercises that cause pain. This tracker is not a diagnosis or individual rehab prescription."},
 {title:"NHS · knee pain and warning signs",url:"https://www.nhs.uk/symptoms/knee-pain/",note:"New marked swelling, locking, giving way, redness/fever or inability to bear weight needs prompt medical assessment."},
 {title:"Dairy Queen Canada · nutrition",url:"https://www.dairyqueen.com/en-ca/nutrition/food-treats/",note:"Medium SKOR Blizzard: 840 kcal, 17 g protein, 122 g carbs, 38 g fat. Canadian listing checked December 3, 2026; other sizes and recipes vary."},
];
