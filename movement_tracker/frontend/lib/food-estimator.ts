import { foods, ingredientMacros } from "./plan";
import { sum, rounded, type Macros } from "./model";
export type Estimate={name:string;macros:Macros;items:string[];warning:string;source:string;matched:boolean};
const quantity=(v:string|undefined)=>{if(!v||v==="a"||v==="an"||v==="some")return 1;if(v==="half")return .5;if(v.includes("/")){const [a,b]=v.split("/").map(Number);return a/b;}return Number(v);};
export function estimateFood(input:string):Estimate {
  let remaining=input.toLowerCase().replace(/[’']/g,"").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,w=>String(["one","two","three","four","five","six","seven","eight","nine","ten"].indexOf(w)+1));
  const items:string[]=[], all:Macros[]=[]; let source="Household-portion estimate; review quantities and all cooking fat.";
  const dq=/\b(?:a\s+)?medium\s+(?:skor|score)\s+blizzard(?:\s+treat)?\b/;
  if(dq.test(remaining)) {remaining=remaining.replace(dq," ");all.push({kcal:840,protein:17,carbs:122,fat:38,fiber:1});items.push("Medium SKOR Blizzard · DQ Canada published nutrition");source="DQ Canada published listing + any additional estimated foods. Sizes/recipes vary.";}
  const patterns:[string,string,number][]=[
    ["egg","(?:large\\s+)?eggs?",1], ["bread","(?:pieces?\\s+of\\s+)?toast|(?:whole[ -]grain\\s+)?bread",1],
    ["hashbrowns","hash\\s*browns?",1], ["chicken","(?:cooked\\s+)?chicken(?:\\s+breasts?)?",2],
    ["beef","(?:lean\\s+)?ground\\s+beef",1.5], ["steak","(?:beef\\s+)?steaks?",1.5],
    ["yogurt","(?:plain\\s+)?(?:greek\\s+)?yog(?:urt|hurt)",1], ["milk","(?:2%\\s+)?milk",1],
    ["rice","(?:cooked\\s+)?rice",1], ["pasta","(?:cooked\\s+)?pasta",1],
    ["peas","(?:frozen\\s+)?peas",1], ["bokchoy","bo[ck]\\s*choy",1],
    ["blueberries","(?:frozen\\s+)?blueberries",1], ["oil","(?:olive\\s+)?oil",1],
    ["pb","peanut\\s+butter",1], ["nutella","nutella",1], ["honey","honey",1],
    ["sardines","(?:wild\\s+)?sardines(?:\\s+in\\s+(?:spring\\s*)?water)?",1],
    ["bacon","(?:cooked\\s+)?bacon",1], ["parmesan","parmesan",1], ["cheese","cheese",1],
    ["kd","(?:kraft|craft)\\s+dinner|mac(?:aroni)?\\s+and\\s+cheese",1],
    ["ramen","buldak(?:\\s+ramen)?",1], ["mrnoodles","mr\\.?\\s+noodles|(?:instant\\s+)?ramen(?:\\s+noodles)?",1],
    ["soup","(?:campbells\\s+)?(?:chunky\\s+)?(?:steak\\s+(?:and\\s+)?potato\\s+)?soup",1],
    ["potato","(?:baked\\s+)?potato(?:es)?",1], ["oats","(?:rolled\\s+)?oats|oatmeal",1],
    ["banana","bananas?",1], ["apple","apples?",1], ["vegetables","(?:mixed|frozen)\\s+vegetables",1],
    ["sriracha","sriracha",1], ["coffee","(?:black\\s+)?coffee|(?:plain\\s+)?tea",1],
  ];
  for(const [key,pattern,defaultQty] of patterns) {
    const regex=new RegExp(`\\b(?:(\\d+\\/\\d+|\\d+(?:\\.\\d+)?|half|some|an?|a)\\s+)?(?:(cups?|tablespoons?|teaspoons?|tbsp|tsp|palms?|slices?|pieces?|packets?|cans?|grams?|g|ml|oz)\\s+(?:of\\s+)?)?(?:${pattern})\\b`,"g");
    remaining=remaining.replace(regex,(match,q:string|undefined,unit:string|undefined)=>{
      let n=q?quantity(q):defaultQty;
      const food=foods[key];
      if(unit) {
        if(/^(g|grams?)$/.test(unit)) n=n/(/palm/.test(food.unit)?100:key==="yogurt"?245:key==="rice"?160:key==="pb"?16:key==="nutella"?6.5:key==="oil"?4.5:key==="potato"?200:150);
        else if(unit==="ml") n=n/250;
        else if(unit==="oz") n=n*28.35/(/palm/.test(food.unit)?100:250);
        else if(/tablespoon|tbsp/.test(unit)&&food.unit==="tsp") n=n*3;
        else if(/teaspoon|tsp/.test(unit)&&food.unit==="tbsp") n=n/3;
        else if(/cups?/.test(unit)&&food.unit==="tsp") n=n*48;
        else if(/cups?/.test(unit)&&food.unit==="tbsp") n=n*16;
        else if(/cups?/.test(unit)&&food.unit==="half-cup") n=n*2;
      }
      if(!Number.isFinite(n)||n<=0||n>30)return match;
      all.push(ingredientMacros({key,qty:n}));items.push(`${Number(n.toFixed(2))} ${food.unit}${n===1?"":"s"} ${food.name.toLowerCase()}${!q?" (assumed portion)":""}`);
      return " ";
    });
  }
  remaining=remaining.replace(/\b(?:i|ive|had|ate|eat|got|get|have|a|an|the|and|with|plus|for|breakfast|lunch|dinner|snack|from|at|dairy|queen|dq|of|some|about|then|today|water|in|springwater)\b/g," ").replace(/[^a-z0-9]+/g," ").trim();
  return {name:input.trim(),macros:rounded(sum(all)),items,matched:all.length>0,source,warning:remaining?`Not counted: “${remaining}”. Add its calories/macros manually before saving, or use a package/restaurant label.`:all.length?"Check portions, cooking oils, sauces and drinks before saving. Household estimates can be 15–25% off or more.":"No reliable match. Enter calories and macros manually from a label or a conservative estimate."};
}
