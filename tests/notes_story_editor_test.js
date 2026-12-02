'use strict';
const assert=require('node:assert/strict');
const {create,paragraphs}=require('../mickeys_notes/static/story-editor.js');
const clone=x=>JSON.parse(JSON.stringify(x));
class Node {
 constructor(){this.children=[];this.dataset={};this.hidden=false;this.disabled=false;this.value='';this._text='';}
 set textContent(v){this._text=String(v);this.children=[];}get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
 set innerHTML(_){throw Error('Saved Story must render as plain text.');}
 append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;this._text='';}focus(){this.focused=true;}pause(){this.paused=true;}reportValidity(){return true;}
}
function harness(handler){
 const names=['story-page','story-edit-form','story-saved-data','story-editor','story-edit','story-save','story-cancel','story-load-saved','story-edit-error','story-edit-status','story-edit-title','story-edit-subtitle','story-edit-context','story-edit-text','story-audio','story-audio-version','story-audio-heading'];
 const n=Object.fromEntries(names.map(k=>[k,new Node()]));
 const saved={revision:2,content:{title:'The Story',subtitle:'My plan',context:'An imagined future.',paragraphs:['First paragraph.','Second paragraph.']},audio_sha256:'abc',audio_matches_text:true};
 n['story-saved-data'].textContent=JSON.stringify(saved);
 const selectors={'.story-reading':new Node(),'.story-audio':new Node(),'h1':new Node(),'.story-heading p':new Node()};
 n['story-page'].querySelector=q=>selectors[q];
 const doc={getElementById:k=>n[k],querySelector:q=>({content:q.includes('app-base')?'/notes':'test-csrf'}),createElement:()=>new Node()};
 const calls=[],server={saved:clone(saved)};
 const fetch=async(path,options)=>{calls.push({path,options});if(handler)return handler(path,options,server);if(options.method==='GET')return reply(server.saved);const body=JSON.parse(options.body);assert.equal(body.revision,server.saved.revision);server.saved={...server.saved,content:body.content,revision:body.revision+1,audio_matches_text:false};return reply({ok:true,revision:server.saved.revision,audio_matches_text:false});};
 const ui=create({document:doc,fetch});return{n,doc,selectors,server,calls,ui};
}
const reply=(body,status=200)=>({ok:status<400,status,json:async()=>clone(body)});
(async()=>{
 assert.deepEqual(paragraphs('One\r\n\r\nTwo\n \nThree'),['One','Two','Three']);
 const h=harness();h.n['story-edit'].onclick();assert.equal(h.n['story-editor'].hidden,false);assert(h.n['story-audio'].paused);assert.equal(h.n['story-edit-text'].value,'First paragraph.\n\nSecond paragraph.');
 h.n['story-edit-text'].value='Updated plan.\n\n<img src=x onerror=bad()> More text.';assert.equal(h.ui.dirty(),true);
 assert.equal(await h.ui.submit(),true);assert.equal(h.calls[0].path,'/notes/api/story');assert.equal(h.calls[0].options.headers['X-CSRF-Token'],'test-csrf');
 assert.deepEqual(h.server.saved.content.paragraphs,['Updated plan.','<img src=x onerror=bad()> More text.']);assert(h.selectors['.story-reading'].textContent.includes('<img src=x'));assert.equal(h.n['story-editor'].hidden,true);assert.equal(h.n['story-audio-version'].hidden,false);assert.equal(h.n['story-audio-heading'].textContent,'Listen to the original recording');assert.equal(h.n['story-edit-status'].textContent,'Story saved.');assert.equal(h.ui.dirty(),false);
 h.n['story-edit'].onclick();h.n['story-edit-text'].value='Cancelled edit.';h.n['story-cancel'].onclick();assert.equal(h.calls.length,1);h.n['story-edit'].onclick();assert(h.n['story-edit-text'].value.startsWith('Updated plan.'));
 console.log('PASS: editor saves and reads back complete paragraphs as plain text; Cancel retains saved Story; original recording is labelled.');
 const conflict=harness((path,options,server)=>options.method==='GET'?reply({...server.saved,revision:4,content:{...server.saved.content,paragraphs:['Saved from another tab.']}}):reply({error:'changed'},409));
 conflict.n['story-edit'].onclick();conflict.n['story-edit-text'].value='Keep my draft.';assert.equal(await conflict.ui.submit(),false);assert.equal(conflict.n['story-edit-text'].value,'Keep my draft.');assert(conflict.n['story-save'].disabled);assert.equal(await conflict.ui.submit(),false);assert.equal(conflict.calls.length,1);assert.equal(await conflict.ui.loadSaved(),true);assert.equal(conflict.n['story-edit-text'].value,'Saved from another tab.');assert(!conflict.n['story-save'].disabled);
 console.log('PASS: conflicting saves preserve the draft and require loading the saved Story before another save.');
 const uncertain=harness((path,options,server)=>{if(options.method==='GET')return reply(server.saved);const body=JSON.parse(options.body);server.saved={...server.saved,content:body.content,revision:3};throw Error('lost response');});uncertain.n['story-edit'].onclick();uncertain.n['story-edit-text'].value='Possibly saved.';assert.equal(await uncertain.ui.submit(),false);assert(uncertain.n['story-save'].disabled);assert.equal(uncertain.n['story-edit-text'].value,'Possibly saved.');await uncertain.ui.loadSaved();assert.equal(uncertain.n['story-edit-text'].value,'Possibly saved.');assert.equal(uncertain.calls.filter(c=>c.options.method==='PUT').length,1);
 console.log('PASS: uncertain saves are not retried or reported as successful; confirmed server version recovers the draft.');
 let finish;const pending=harness(()=>new Promise(resolve=>{finish=resolve;}));pending.n['story-edit'].onclick();pending.n['story-edit-text'].value='An edit.';const saving=pending.ui.submit();assert(pending.n['story-edit-text'].disabled);assert.equal(await pending.ui.submit(),false);finish(reply({ok:true,revision:3,audio_matches_text:true}));assert.equal(await saving,true);assert.equal(pending.calls.length,1);assert.equal(pending.n['story-audio-version'].hidden,true);
 console.log('PASS: in-flight saves prevent duplicate writes and preserve matching-audio status.');
 const invalid=harness();invalid.n['story-edit'].onclick();invalid.n['story-edit-text'].value=' \n ';assert.equal(await invalid.ui.submit(),false);assert.equal(invalid.calls.length,0);assert(!invalid.n['story-edit-error'].hidden);
 console.log('PASS: empty Story cannot replace the saved document.');
 for(const x of[h,conflict,uncertain,pending,invalid])x.ui.destroy();
})().catch(error=>{console.error(error);process.exitCode=1;});
