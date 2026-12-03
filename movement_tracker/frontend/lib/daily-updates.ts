export function parseDailyUpdate(text:string) {
 const normalized=text.toLowerCase().replace(/\b(forty-five|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|sixty)\b/g,w=>String(({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,fifteen:15,twenty:20,thirty:30,forty:40,'forty-five':45,sixty:60} as Record<string,number>)[w]));
 let walkingMinutes=0;
 // Bound each walking clause so food, driving and unrelated times are not added.
 const clauses=normalized.split(/[!?;,]|\.(?=\s|$)|\b(?:and then|then|and(?=\s+(?:i\s+)?(?:walk|drove)))\b/);
 for(const clause of clauses) {
  if(!/\bwalk(?:ed|ing)?\b/.test(clause))continue;
  if(/\b(?:will|plan|planning|tomorrow|should|going to|didnt|did not|didn’t)\b/.test(clause))continue;
  for(const m of clause.matchAll(/\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/g))walkingMinutes+=Number(m[1])*(/^h/.test(m[2])?60:1);
 }
 const foodClauses=text.split(/(?<=[.!?;])\s+|,|\band then\b|\bthen\b/i).filter(s=>/\b(?:ate|eaten|eat|had|breakfast|lunch|dinner|snack|blizzard)\b/i.test(s)&&!/\b(?:will|tomorrow|plan to)\b/i.test(s));
 return {walkingMinutes:Math.min(600,walkingMinutes),foodText:foodClauses.join(', ').trim()};
}
