'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const copy = value => JSON.parse(JSON.stringify(value));
function task() {
 const options = [{key:'minimum',text:'150 calls, aim for 5–7 bookings (minimum)',calls:150,bookings_low:5,bookings_high:7}, {key:'standard',text:'225 calls, aim for 8–11 bookings (standard)',calls:225,bookings_low:8,bookings_high:11}, {key:'maximum',text:'300 calls, aim for 10–14 bookings (maximum)',calls:300,bookings_low:10,bookings_high:14}];
 return {id:'bmt-crm-choice', source:'bmt-crm', done:false, text:options[0].text, bmt_priority:{key:'call_goal', horizon:'day', period:'2026-12-02', options, selected_option:'minimum'}, extra:{keep:true}};
}
class Element {
 constructor(tag='div') { this.tagName=tag.toUpperCase(); this.children=[]; this.attributes={}; this.className=''; this.value=''; }
 append(...children) { this.children.push(...children); }
 setAttribute(key,value) { this.attributes[key]=value; }
}
let passed=0;
function test(name,run) { run(); passed++; console.log('PASS:',name); }
for (const file of ['app.js','general.js']) {
 const source = fs.readFileSync('mickeys_notes/static/'+file,'utf8');
 const begin = source.indexOf('// BMT tier completion:'), end = source.indexOf('// End BMT call-goal choice.');
 const context = {document:{createElement:tag=>new Element(tag)}};
 vm.createContext(context); vm.runInContext(source.slice(begin,end),context);
 function render(item) {
  const row=new Element(), label=new Element('label'), checkbox=new Element('input'), text=new Element('span');
  checkbox.type='checkbox'; checkbox.checked=item.done; label.append(checkbox,text); row.append(label);
  let changes=0; const control=context.callGoalControl(row,item,text,checkbox,()=>{ changes++; }); if(control)row.append(control);
  return {row,label,checkbox,text,control,select:control?.children[0],changes:()=>changes};
 }
 test(file+': one choice control supplies three options outside the single checkbox label',()=>{
  const item=task(), ui=render(item);
  assert.equal(ui.label.children.filter(node=>node.type==='checkbox').length,1);
  assert.equal(ui.row.children.filter(node=>node.tagName==='LABEL').length,1);
  assert(!ui.label.children.includes(ui.control)); assert(!ui.label.children.includes(ui.select));
  assert.deepEqual(ui.select.children.map(option=>option.textContent),['Minimum','Standard','Maximum']);
  let stops=0; ui.select.onclick({stopPropagation(){stops++;}}); ui.select.onpointerdown({stopPropagation(){stops++;}});
  assert.equal(stops,2); assert.equal(item.done,false); assert.equal(ui.changes(),0);
 });
 test(file+': selecting any option changes only the chosen text and metadata, staying unchecked',()=>{
  const item=task(), original=copy(item.bmt_priority.options), ui=render(item);
  for(const selected of ['standard','maximum','minimum']) {
   ui.select.value=selected; ui.select.onchange();
   assert.equal(item.bmt_priority.selected_option,selected); assert.equal(item.text,original.find(option=>option.key===selected).text);
   assert.equal(ui.text.textContent,item.text); assert.equal(item.done,false); assert.equal(ui.checkbox.checked,false);
  }
  assert.deepEqual(item.bmt_priority.options,original); assert.deepEqual(item.extra,{keep:true}); assert.equal(ui.changes(),3);
 });
 test(file+': a different choice clears completion instead of claiming a higher target was completed',()=>{
  const item=task(); item.done=true; item.completed_on='2026-12-01'; item.completion_date_unknown=true;
  const ui=render(item); ui.select.value='minimum'; ui.select.onchange();
  assert.equal(item.done,true); assert.equal(ui.changes(),0,'The same selection does not undo completion');
  ui.select.value='maximum'; ui.select.onchange();
  assert.equal(item.done,false); assert.equal(ui.checkbox.checked,false); assert(!item.completed_on); assert(!item.completion_date_unknown);
  context.setTaskDone([item],item,true,'2026-12-02'); assert.equal(item.done,true); assert.equal(item.completed_on,'2026-12-02');
 });
 test(file+': choice completion never couples with legacy tiers, personal tasks or other dates',()=>{
  const item=task(), personal={id:'personal',text:'Personal',done:false}, other=task(); other.id+='other'; other.bmt_priority.period='2026-12-03';
  const before=copy([personal,other]); context.setTaskDone([item,personal,other],item,true,'2026-12-02');
  assert.equal(item.done,true); assert.deepEqual([personal,other],before); assert.equal(context.bmtTier(item),null);
 });
 test(file+': malformed metadata or personal lookalikes never receive a choice selector',()=>{
  for(const mutate of [item=>{item.id='personal';}, item=>{item.source='personal';}, item=>{item.bmt_priority.options.push(copy(item.bmt_priority.options[0]));}, item=>{item.bmt_priority.selected_option='unknown';}, item=>{item.bmt_priority.options[0].calls=-1;}, item=>{item.bmt_priority.period='2026-02-30';}]) {
   const item=task(); mutate(item); assert.equal(render(item).control,null);
  }
 });
 test(file+': goal text remains literal text rather than HTML',()=>{
  const item=task(); item.bmt_priority.options[1].text='<strong>225 calls</strong>'; const ui=render(item);
  ui.select.value='standard'; ui.select.onchange(); assert.equal(ui.text.textContent,'<strong>225 calls</strong>'); assert.equal(ui.text.children.length,0);
 });
}
console.log('PASS:',passed,'Notes call-goal UI checks');
