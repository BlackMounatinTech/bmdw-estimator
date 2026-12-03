const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='mickeys-vision-v1';
const fallback={name:'Mickey',sprint_calls:1000,sprint_clients:8,sprint_days:5,brand:'Sharp Nootropics',home_window:'March–April 2027',birthday_window:'April 5, 2027',brand_window:'November–December 2027',exit_window:'January 2028',exit_target:'$100 million',mission:'Build homes, help people, and grow a real estate portfolio. Aim to become the largest land and dwelling owner in the world.',why:'God. Family. Freedom. Build useful things and help people.'};
function read(key,def){try{return JSON.parse(localStorage.getItem(KEY+key))??def;}catch{return def;}}
function write(key,value){try{localStorage.setItem(KEY+key,JSON.stringify(value));return true;}catch{notify('Device storage is unavailable. Keep this page open until it syncs.');return false;}}
let data=read(':state',{profile:fallback,revision:0,history:[],points:0,rounds:0,streak:0,today_rounds:0}),context=read(':context',{today:[],week:[],month:[],quarter:[],birthday:[],available:false}),csrf='',online=false,pending=read(':pending',[]),draft=read(':draft',null),screen='home',result=null,visualUntil=0,visualTimer=null,activeTimer=null,lastTick=Date.now(),saving=false,modal=null;
const modes={quick:{name:'Quick reset',minutes:2,subtitle:'Between calls',cards:5},focus:{name:'Focus round',minutes:5,subtitle:'Find the next move',cards:8},deep:{name:'Deep vision',minutes:10,subtitle:'Take a proper break',cards:11}};
function notify(text){const el=$('#toast');el.textContent=text;el.classList.add('show');clearTimeout(notify.timer);notify.timer=setTimeout(()=>el.classList.remove('show'),4500);}
function localDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function time(sec){sec=Math.max(0,Math.ceil(sec));return `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;}
function profile(){return data.profile??fallback;}
async function api(path,body,method='POST'){
 const response=await fetch('api/'+path,{method:body===undefined?'GET':method,headers:body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const value=await response.json();if(!response.ok)throw Error(value.error||'Could not save.');return value;
}
async function connect(silent=false){
 try{const fresh=await api('state');csrf=fresh.csrf;data=fresh;online=true;const cache={...fresh};delete cache.csrf;write(':state',cache);try{context=await api('context');write(':context',context);}catch{}await syncPending();}
 catch{online=false;}
 if(!silent||screen!=='round'&&!modal)render();
}
async function syncPending(){
 if(!online||saving)return;saving=true;
 try{
  for(const item of [...pending]){
   await api('sessions',item.session);
   if(item.notesWanted)await api('notes',{session_id:item.session.id});
   pending=pending.filter(p=>p.session.id!==item.session.id);write(':pending',pending);
  }
  const fresh=await api('state');csrf=fresh.csrf;data=fresh;const cached={...fresh};delete cached.csrf;write(':state',cached);
 }catch(e){online=false;notify('Saved on this device. Sync will retry when the server returns.');}
 finally{saving=false;}
}
function notesTarget(){const t=(context.today??[]).find(t=>t.bmt_priority?.key==='call_goal');return t?.text||'Your call target is editable in My vision.';}
function noteOptions(){return (context.today??[]).filter(t=>!t.done&&!/^Find multitool$/i.test(t.text)).slice(0,4);}
const affirmations=['I am focused on the next right action.','I am disciplined, capable, and consistent.','I am building a life that serves God, my family, and others.'];
const focusLabels={wendy:'Finish Wendy’s',calls:'Make the calls',clients:'Win the next client',money:'Clear money pressure'};
function actionOptions(focus){
 const choices={wendy:['Finish the next remaining item at Wendy’s','Confirm Wendy’s invoice and payment next step','Write the final Wendy’s completion checklist'],calls:['Make the next 25 focused calls','Review the call list, then make the first 10 calls','Practise the opener once, then start the next call block'],clients:['Prepare for the next booked sales meeting','Follow up with the strongest open prospect','Finish the next client onboarding step'],money:['Review cash collected and the next bills due','Write the vendor payment plan for this month','Confirm the next outstanding invoice status']};
 return choices[focus]??choices.calls;
}
function cards(){
 const p=draft?.profile||profile(),f=draft?.focus||'calls',daily=Math.ceil(p.sprint_calls/p.sprint_days);
 const bank={
  week:{id:'week',eyebrow:'LOOK BACK',title:'How has the week really felt?',text:'An honest answer is useful.',options:['Moving forward','A mixed week','Stuck or distracted','I need a reset']},
  evidence:{id:'evidence',eyebrow:'REAL PROGRESS',title:'What actually moved?',text:'Picture one real example, even a small one.',options:['Work finished or cash collected','Calls or meetings completed','A delivery problem solved','I need to track this better']},
  focus:{id:'focus',eyebrow:'THIS WEEK',title:'What moves life forward right now?',text:'Choose one lane for this break.',options:Object.entries(focusLabels).map(([value,label])=>({value,label}))},
  now:{id:'now',eyebrow:'FIND THE NEXT STEP',title:{wendy:'Where is Wendy’s at?',calls:'What call block can you start?',clients:'What gets the next deal moving?',money:'What needs attention first?'}[f],text:'Choose the real bottleneck.',options:{wendy:['Work still needs finishing','Invoice needs attention','Payment needs a follow-up','I need to check the exact status'],calls:['The next 25 calls','The next 50 calls','Prepare, then the first 10','My saved Notes priority'],clients:['Prepare for a meeting','Follow up with a prospect','Ask for a clear decision','Deliver what I already sold'],money:['Collect an invoice','List vendor obligations','Review actual cash','Make a clear payment plan']}[f]},
  link:{id:'link',eyebrow:'CONNECT THE DOTS',title:'Why does this small job matter?',text:{wendy:'Finish Wendy’s. Get paid. Clear vendor obligations. Head to your parents with more breathing room.',calls:'Calls create conversations. Good conversations can become meetings. Meetings can become clients. Track each step.',clients:'A paying client needs a good result. Good delivery and retention help build a company worth owning.',money:'A clear picture of collected cash and obligations makes the next decision easier.'}[f],options:['That is the connection','I need to make the next step smaller','I want the big picture again']},
  maths:{id:'maths',eyebrow:'MAKE IT SMALLER',title:`${p.sprint_calls.toLocaleString()} calls over ${p.sprint_days} workdays.`,text:`What daily average covers that sprint? Round up. The ${p.sprint_clients}-client target is an outcome goal, not a promise.`,options:[daily,Math.max(1,Math.round(daily/2)),daily*2].filter((v,i,a)=>a.indexOf(v)===i).sort((a,b)=>(String(a)+draft.id).localeCompare(String(b)+draft.id)).map(v=>({value:String(v),label:`${v.toLocaleString()} calls per day`})),correct:String(daily)},
  home:{id:'home',eyebrow:p.home_window,title:'Picture the new home.',text:'A calm place to live and work. What matters most about it?',options:['Breathing room and a proper workspace','A place to build family life','A clean, steady daily routine']},
  birthday:{id:'birthday',eyebrow:p.birthday_window,title:'Picture the C63 S.',text:'Treat it as an earned reward. What do you want it to represent?',options:['I kept my commitments','The business can carry it','A milestone I chose deliberately']},
  vision:{id:'vision',eyebrow:'VISION REHEARSAL',title:`Picture ${p.exit_window}.`,text:`You are aiming for a ${p.exit_target} exit. Then capital supports real estate and ${p.brand}. This is a future to work toward, not a result already achieved.`,options:['Build a company that serves clients well','Build the team and systems behind it','Keep the larger mission in view']},
  process:{id:'process',type:'visual',eyebrow:'SEE THE PROCESS',title:'See the next ten minutes.',text:{wendy:'Picture arriving, checking the final work, and finishing one specific item. See yourself confirming the invoice or payment step.',calls:'Picture the CRM open. Dial the first number. Listen. Ask a clean question. Write the next step. Then make the next call.',clients:'Picture a prepared conversation. Ask the key question, listen to the answer, and agree on a clear next step.',money:'Picture opening the numbers, separating collected cash from expected cash, and choosing the next clear admin step.'}[f],seconds:{quick:15,focus:45,deep:90}[draft.mode]},
  obstacle:{id:'obstacle',eyebrow:'MAKE IT PRACTICAL',title:'What could pull you off course?',text:'Pick it, then choose a response you can actually use.',options:['Scrolling or another tab','Planning instead of starting','Waiting for the right mood','An unclear first step']},
  affirmations:{id:'affirmations',type:'affirmations',eyebrow:'SAY IT OUT LOUD',title:'Speak with intention.',text:'Take a breath. Say each one slowly.',options:['I said them aloud','I said them quietly to myself']},
  gratitude:{id:'gratitude',eyebrow:'THANK GOD',title:'Pause. Thank God.',text:'Thank You, God, for today, for the people in my life, and for the opportunity to build something useful. Help me act with wisdom, discipline, and gratitude. Name one thing you are grateful for.',options:['I paused and thanked God','I took a quiet moment of gratitude']},
  action:{id:'action',type:'action',eyebrow:'BACK TO THE REAL WORLD',title:'What is your next move?',text:'One action. Small enough to start after this break.',options:actionOptions(f)}
 };
 const ids={quick:['focus','now','link','process','affirmations','gratitude','action'],focus:['week','focus','now','maths','vision','process','obstacle','affirmations','gratitude','action'],deep:['week','evidence','focus','now','link','maths','home','birthday','vision','process','affirmations','gratitude','action']}[draft.mode];
 return ids.map(id=>bank[id]);
}
function header(extra=''){return `<header class="top"><button class="brand" data-action="home"><span class="brand-symbol">✝</span><span>Mickey’s <b>Vision</b></span></button><span class="sync ${online?'':'offline'}">${online?'Synced':pending.length?'Saved here · sync pending':'Device mode'}</span>${extra}</header>`;}
function nav(){return `<nav class="bottom-nav" aria-label="Vision navigation"><button data-action="home" class="${screen==='home'?'active':''}">Play</button><button data-action="map" class="${screen==='map'?'active':''}">My vision</button><button data-action="history" class="${screen==='history'?'active':''}">Rounds</button><a href="/notes/">Notes</a><a href="/movement/">Movement</a></nav>`;}
function home(){
 const p=profile(),todayTasks=noteOptions(),latest=data.history?.[0];
 return `${header()}<main class="home"><section class="hero"><div class="mountain" aria-hidden="true"><svg viewBox="0 0 800 220"><path d="m0 220 180-140 125 97L460 0l190 182 75-83 75 121z" fill="currentColor"/></svg></div><span class="eyebrow">WE WIN. WE CONQUER.</span><h1>See it.<br><em>Build it.</em></h1><p>A short break. A clear picture.<br>One real next move.</p><div class="hero-pill">Thank God. Keep going.</div></section><div class="score-strip"><span><b>${data.points||0}</b> focus XP</span><span><b>${data.streak||0}</b> day streak</span><span><b>${data.today_rounds||0}</b> rounds today</span></div>${draft?`<button class="resume" data-action="resume"><span>Resume your ${modes[draft.mode].name.toLowerCase()}</span><b>${time(draft.remaining)}</b></button>`:''}<section class="choose"><div class="section-title"><h2>Pick your break.</h2><span>Finish whenever you’re ready.</span></div>${Object.entries(modes).map(([key,m],i)=>`<button class="mode-card" data-action="start" data-mode="${key}"><span class="mode-icon">${['◉','◎','✦'][i]}</span><span><strong>${m.name}</strong><small>${m.subtitle}</small></span><b>${m.minutes}<small> min</small></b></button>`).join('')}</section><details class="notes-peek"><summary>Today’s focus from Mickey’s Notes</summary>${context.available?todayTasks.map(t=>`<p>${esc(t.text)}</p>`).join('')||'<p>No unfinished priorities found.</p>':'<p>Notes will refresh when the server is available.</p>'}<a href="/notes/">Open Notes</a></details><details class="notes-peek"><summary>My affirmations & gratitude</summary>${affirmations.map(a=>`<p>${esc(a)}</p>`).join('')}<p><b>Thank God.</b> Pause and name one thing you are grateful for today.</p></details><p class="quiet-foot">XP rewards focus practice. It does not count calls, clients or money earned.</p></main>${nav()}`;
}
function renderRound(){
 const deck=cards(),card=deck[draft.index],m=modes[draft.mode];
 if(!card)return renderSummaryDraft();
 const paused=draft.paused||draft.remaining<=0&&!draft.finishing;
 let content='';
 if(card.type==='affirmations'){
  content=`<div class="affirmations">${affirmations.map(a=>`<p>${esc(a)}</p>`).join('')}</div><div class="answers">${card.options.map((o,i)=>`<button class="answer" data-action="answer" data-index="${i}">${esc(o)}</button>`).join('')}</div>`;
 }else if(card.type==='visual'){
  const sec=visualUntil?Math.max(0,Math.ceil((visualUntil-Date.now())/1000)):card.seconds;
  content=`<div class="visual-orbit"><span id="visual-count">${sec}</span><small>seconds to picture it</small></div><button class="answer primary-answer" data-action="visual-done">I can see the next step</button><small class="subtle">Take the time you need. You can continue early.</small>`;
 }else if(card.type==='action'){
  const saved=noteOptions().find(t=>t.bmt_priority?.key==='priority_action');
  content=`<div class="answers">${card.options.map((o,i)=>`<button class="answer" data-action="commit" data-index="${i}">${esc(o)}</button>`).join('')}${saved?`<button class="answer saved-priority" data-action="notes-priority">Use my Notes priority<small>${esc(saved.text)}</small></button>`:''}</div><details class="custom-action"><summary>Write my own next action</summary><textarea id="custom-action" maxlength="1000" placeholder="After this break, I will…"></textarea><button class="small-button" data-action="custom-commit">Finish with this action</button></details>`;
 }else content=`<div class="answers">${card.options.map((option,i)=>`<button class="answer" data-action="answer" data-index="${i}">${esc(typeof option==='string'?option:option.label)}</button>`).join('')}</div>`;
 return `${header()}<main class="round"><div class="round-top"><span>${m.name} · ${draft.index+1}/${deck.length}</span><button class="timer ${draft.remaining<30?'near-end':''}" data-action="pause" aria-label="${draft.paused?'Resume':'Pause'} break timer"><span id="round-time">${time(draft.remaining)}</span><small>${draft.paused?'Resume':'Pause'}</small></button></div><div class="progress"><i style="width:${draft.index/deck.length*100}%"></i></div><section class="question" aria-live="polite"><span class="eyebrow">${esc(card.eyebrow)}</span><h1>${esc(card.title)}</h1><p>${esc(card.text)}</p>${card.id==='maths'?`<small class="context-note">Saved Notes today: ${esc(notesTarget())}</small>`:''}${content}</section><div class="round-bottom"><button data-action="back" ${draft.index===0?'disabled':''}>Back</button><button data-action="end-early">End break</button></div></main>${paused?`<div class="overlay"><section class="sheet"><span class="eyebrow">${draft.remaining<=0?'TIME TO RETURN':'PAUSED'}</span><h2>${draft.remaining<=0?'Break’s up. Choose one next move.':'A call came in? You’re good.'}</h2><p>${draft.remaining<=0?'Save one action and get back to your day.':'Your place is saved on this device.'}</p>${draft.remaining>0?'<button class="solid" data-action="pause">Resume round</button>':''}<button class="outline" data-action="end-early">Choose my next action</button><button class="text-button" data-action="save-exit">Save & leave</button></section></div>`:''}`;
}
function resultView(){
 const r=result||data.history?.[0];if(!r)return home();const queued=pending.some(p=>p.session.id===r.id),sent=r.sent_to_notes||pending.find(p=>p.session.id===r.id)?.notesWanted;
 return `${header()}<main class="result"><div class="win-emblem">✦</div><span class="eyebrow">ROUND SAVED${queued?' ON THIS DEVICE':''}</span><h1>See the future.<br><em>Do this next.</em></h1><div class="xp-earned">+${r.points??Math.min(100,Object.keys(r.answers||{}).length*5)+10} focus XP</div><section class="commitment"><small>MY NEXT MOVE</small><h2>${esc(r.action)}</h2></section><button class="solid" data-action="send-notes" ${sent?'disabled':''}>${sent?queued?'Notes send queued':'Added to today’s Notes':'Send this to today’s Notes'}</button><a class="outline link-button" href="/notes/">Open Mickey’s Notes</a><button class="text-button" data-action="home">Back to the day</button><p class="quiet-foot">${queued?'This round is on this device and will sync when Render returns.':'Your round is saved on the server.'} Visualization is rehearsal. The action is the real-world step.</p></main>${nav()}`;
}
function mapView(){const p=profile();return `${header()}<main class="map-view"><span class="eyebrow">GOD · FAMILY · FREEDOM</span><h1>Keep the whole<br><em>picture in view.</em></h1><p class="intro">A direction to build toward. Dates and outcomes are goals.</p><div class="journey">${[
 ['NOW','Finish Wendy’s. Get paid.','Finish the work, clarify the invoice and collection step, and keep promises.'],
 ['THIS MONTH','Clear vendor obligations. Visit family.','Your Notes includes vendor debt, house preparation and going to your parents.'],
 [p.home_window,'A new home in Comox / Courtenay.','A calm base, a proper workspace, and room for life.'],
 [p.birthday_window,'The C63 S milestone.','An earned reward, carried by a business that can support it.'],
 [p.brand_window,`Build ${p.brand}.`,'Work toward a trusted nootropics and health brand that helps people.'],
 [p.exit_window,`Aim for a ${p.exit_target} exit.`,'Build the clients, delivery, team and buyer-ready systems. A target is not an assured sale or take-home cash.'],
 ['THE LONG VIEW','Real estate. Homes. Lasting impact.',p.mission]
 ].map(([when,title,body],i)=>`<article class="milestone"><span>${String(i+1).padStart(2,'0')}</span><div><small>${esc(when)}</small><h2>${esc(title)}</h2><p>${esc(body)}</p></div></article>`).join('')}</div><section class="scenario"><h2>Make the example concrete.</h2><p>${p.sprint_calls.toLocaleString()} calls / ${p.sprint_days} workdays ≈ <b>${Math.ceil(p.sprint_calls/p.sprint_days)} calls a day</b>. ${p.sprint_clients} clients is an outcome target; conversion varies.</p><small>This is your editable sprint example. Your saved Notes call targets stay separate.</small></section><button class="outline" data-action="settings">Edit my vision & sprint</button><a class="outline link-button" href="/notes/story">Read The Story in Notes</a><details class="notes-peek"><summary>My saved Notes horizons</summary>${['week','month','quarter','birthday'].map(k=>`<h3>${({week:'This week',month:'This month',quarter:'This quarter',birthday:'By my birthday'})[k]}</h3>${(context[k]||[]).filter(t=>!t.done).map(t=>`<p>${esc(t.text)}</p>`).join('')||'<p>No saved tasks.</p>'}`).join('')}</details></main>${nav()}`;}
function historyView(){const queued=pending.map(p=>({...p.session,points:Math.min(100,Object.keys(p.session.answers).length*5)+10,day:localDay(),queued:true}));const rows=[...queued,...(data.history||[]).filter(h=>!queued.some(q=>q.id===h.id))];return `${header()}<main class="history"><span class="eyebrow">FOCUS PRACTICE</span><h1>Your rounds.<br><em>Your next moves.</em></h1><div class="score-strip"><span><b>${data.rounds||0}</b> saved rounds</span><span><b>${data.points||0}</b> focus XP</span><span><b>${data.streak||0}</b> day streak</span></div>${rows.length?rows.map(r=>`<article class="history-card"><header><span>${esc(r.day)} · ${modes[r.mode]?.name||r.mode}</span><b>+${r.points} XP</b></header><h2>${esc(r.action)}</h2><p>${esc(focusLabels[r.focus]||r.focus)} · ${r.queued?'Waiting to sync':r.sent_to_notes?'Added to Notes':'Saved'}</p><button class="small-button" data-action="view-round" data-id="${esc(r.id)}">Open round</button><details><summary>My answers</summary>${Object.entries(r.answers||{}).map(([k,v])=>`<p><b>${esc(k)}:</b> ${esc(v)}</p>`).join('')}</details></article>`).join(''):'<div class="empty"><h2>Your first round starts here.</h2><p>Take two minutes. Leave with one next move.</p><button class="solid" data-action="home">Choose a round</button></div>'}<button class="outline" data-action="retry">Sync saved rounds</button></main>${nav()}`;}
function settingsView(){const p=profile();return `<div class="overlay"><section class="sheet settings-sheet"><button class="close" data-action="close-modal" aria-label="Close settings">×</button><span class="eyebrow">YOUR WORDS · YOUR TARGETS</span><h2>Make it yours.</h2><form id="settings-form">${[['sprint_calls','Calls in sprint','number'],['sprint_clients','Client outcome target','number'],['sprint_days','Workdays in sprint','number'],['brand','Brand name','text'],['home_window','Home goal window','text'],['birthday_window','Birthday milestone','text'],['brand_window','Sharp launch goal window','text'],['exit_window','Exit goal window','text'],['exit_target','Exit value target','text']].map(([key,label,type])=>`<label>${label}<input name="${key}" type="${type}" value="${esc(p[key])}" required ${type==='number'?'min="1" max="100000"':'maxlength="100"'}></label>`).join('')}<label>What it is for<textarea name="why" maxlength="1000">${esc(p.why)}</textarea></label><label>Long-term mission<textarea name="mission" maxlength="1000">${esc(p.mission)}</textarea></label><button class="solid" type="submit">Save my vision</button><small>Saving changes the game, not your existing Notes call goals.</small></form></section></div>`;}
function render(){
 if(screen==='round'&&!draft)screen='home';
 $('#app').innerHTML=(screen==='round'?renderRound():screen==='result'?resultView():screen==='map'?mapView():screen==='history'?historyView():home())+(modal==='settings'?settingsView():'');
}
function saveDraft(){write(':draft',draft);}
function start(mode){if(draft&&!confirm('Start a new round? Your unfinished round on this device will be replaced.'))return;draft={id:crypto.randomUUID(),mode,index:0,focus:'calls',profile:structuredClone(profile()),answers:{},remaining:modes[mode].minutes*60,elapsed:0,paused:false};saveDraft();screen='round';visualUntil=0;lastTick=Date.now();render();}
function advance(value){const card=cards()[draft.index];draft.answers[card.id]=value;if(card.id==='focus')draft.focus=value;draft.index++;draft.visualLeft=undefined;visualUntil=0;saveDraft();render();}
function choose(index){const card=cards()[draft.index],option=card.options[index],value=typeof option==='string'?option:option.value;if(card.correct&&value!==card.correct)notify(`${card.correct} calls/day covers the example sprint. Real conversion still varies.`);advance(value);}
async function finishRound(action){
 if(!action.trim()){notify('Choose one clear next action.');return;}
 const current=draft;current.answers.action=action;const saved={id:current.id,mode:current.mode,focus:current.focus,answers:current.answers,action:action.trim(),elapsed:Math.round(current.elapsed)};
 pending=pending.filter(p=>p.session.id!==saved.id);pending.push({session:saved,notesWanted:false});write(':pending',pending);draft=null;write(':draft',null);result={...saved,day:localDay(),points:Math.min(100,Object.keys(saved.answers).length*5)+10};screen='result';visualUntil=0;render();if(online){await syncPending();result=data.history.find(h=>h.id===saved.id)||result;render();}
}
function renderSummaryDraft(){draft.index=cards().length-1;return renderRound();}
async function sendNotes(){
 if(!result)return;
 const queued=pending.find(p=>p.session.id===result.id);
 if(queued){queued.notesWanted=true;write(':pending',pending);notify('The action will be sent to Notes when this round syncs.');if(online)await syncPending();}
 else if(online){try{await api('notes',{session_id:result.id});result.sent_to_notes=true;notify('Added to today’s Notes.');await syncPending();}catch(e){pending.push({session:{id:result.id,mode:result.mode,focus:result.focus,answers:result.answers,action:result.action,elapsed:result.elapsed},notesWanted:true});write(':pending',pending);notify('Notes send is queued. It will retry without adding duplicates.');}}
 else{pending.push({session:{id:result.id,mode:result.mode,focus:result.focus,answers:result.answers,action:result.action,elapsed:result.elapsed},notesWanted:true});write(':pending',pending);notify('Queued for Notes when the server returns.');}
 render();
}
$('#app').addEventListener('click',async event=>{
 const button=event.target.closest('[data-action]');if(!button||button.disabled)return;
 const a=button.dataset.action;
 if(a==='home'){if(draft&&screen==='round'){draft.paused=true;saveDraft();}screen='home';modal=null;render();}
 else if(a==='map'||a==='history'){screen=a;render();}
 else if(a==='start')start(button.dataset.mode);
 else if(a==='resume'){screen='round';draft.paused=false;lastTick=Date.now();render();}
 else if(a==='answer')choose(Number(button.dataset.index));
 else if(a==='back'){draft.index=Math.max(0,draft.index-1);visualUntil=0;saveDraft();render();}
 else if(a==='pause'){if(visualUntil){draft.visualLeft=Math.max(0,(visualUntil-Date.now())/1000);visualUntil=0;}draft.paused=!draft.paused;lastTick=Date.now();saveDraft();render();}
 else if(a==='end-early'){draft.paused=false;draft.finishing=true;draft.index=cards().length-1;visualUntil=0;saveDraft();render();}
 else if(a==='save-exit'){draft.paused=true;saveDraft();screen='home';render();}
 else if(a==='visual-done')advance('I pictured the next real action.');
 else if(a==='commit')await finishRound(cards()[draft.index].options[Number(button.dataset.index)]);
 else if(a==='notes-priority')await finishRound(noteOptions().find(t=>t.bmt_priority?.key==='priority_action')?.text||actionOptions(draft.focus)[0]);
 else if(a==='custom-commit')await finishRound($('#custom-action').value);
 else if(a==='send-notes')await sendNotes();
 else if(a==='retry'){await connect();notify(online?'Synced.':'Server unavailable. Your pending rounds are still on this device.');}
 else if(a==='settings'){modal='settings';render();}
 else if(a==='close-modal'){modal=null;render();}
 else if(a==='view-round'){result=pending.find(p=>p.session.id===button.dataset.id)?.session||data.history.find(h=>h.id===button.dataset.id);screen='result';render();}
 if(a==='home'||a==='map'||a==='history')window.scrollTo({top:0,behavior:'smooth'});
});
$('#app').addEventListener('submit',async event=>{if(event.target.id!=='settings-form')return;event.preventDefault();if(!online){notify('Reconnect to save shared goal settings. Your current round still works offline.');return;}const fields=Object.fromEntries(new FormData(event.target));for(const key of ['sprint_calls','sprint_clients','sprint_days'])fields[key]=Number(fields[key]);try{const out=await api('profile',{profile:{...profile(),...fields},revision:data.revision},'PUT');data.profile=out.profile;data.revision=out.revision;const cached={...data};delete cached.csrf;write(':state',cached);modal=null;notify('Vision updated. Existing Notes goals were left as they were.');render();}catch(e){notify(e.message);}});
setInterval(()=>{
 const now=Date.now(),seconds=Math.min(3,(now-lastTick)/1000);lastTick=now;
 if(screen==='round'&&draft&&!draft.paused&&!draft.finishing&&draft.remaining>0){draft.remaining=Math.max(0,draft.remaining-seconds);draft.elapsed+=seconds;const card=cards()[draft.index];if(card?.type==='visual'&&!visualUntil)visualUntil=now+(draft.visualLeft??card.seconds)*1000;draft.visualLeft=undefined;const timer=$('#round-time');if(timer)timer.textContent=time(draft.remaining);const visual=$('#visual-count');if(visual&&visualUntil)visual.textContent=String(Math.max(0,Math.ceil((visualUntil-now)/1000)));if(draft.remaining<=0){saveDraft();render();}else if(Math.floor(draft.elapsed)%15===0)saveDraft();}
},500);
window.addEventListener('pagehide',()=>{if(draft){draft.paused=true;saveDraft();}});
window.addEventListener('online',()=>connect(true));
setInterval(()=>{if(!online||pending.length)connect(true);},30000);
window.addEventListener('offline',()=>{online=false;render();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&draft){draft.paused=true;saveDraft();if(screen==='round')render();}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js',{scope:'./'}).catch(()=>{});
render();connect();
