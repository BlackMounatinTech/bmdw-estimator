(function (root, factory) {
 'use strict';
 const api = factory(root);
 if (typeof module === 'object' && module.exports) module.exports = api;
 else {
  root.NotesStoryEditor = api;
  const ready = () => api.create();
  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', ready, {once:true});
  else ready();
 }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
 'use strict';
 const copy = value => JSON.parse(JSON.stringify(value));
 function paragraphs(text) { return text.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n+/).map(part => part.trim()).filter(Boolean); }
 function create({document:doc=root.document, fetch:fetcher=root.fetch?.bind(root)} = {}) {
  const get = id => doc?.getElementById(id), page=get('story-page'), form=get('story-edit-form');
  if (!page || !form || page.dataset.editorBound) return null;
  page.dataset.editorBound='true';
  let saved=JSON.parse(get('story-saved-data').textContent), busy=false, stale=false, editing=false;
  const panel=get('story-editor'), edit=get('story-edit'), save=get('story-save'), cancel=get('story-cancel'), reload=get('story-load-saved'), error=get('story-edit-error'), status=get('story-edit-status');
  const fields={title:get('story-edit-title'),subtitle:get('story-edit-subtitle'),context:get('story-edit-context'),text:get('story-edit-text')};
  const reading=page.querySelector('.story-reading'), audioPanel=page.querySelector('.story-audio'), audio=get('story-audio');
  const base=doc.querySelector('meta[name="app-base"]')?.content || '';
  const original = () => saved.content || {title:'The Story',subtitle:'',context:'',paragraphs:[]};
  function fill() { const c=original();for (const key of ['title','subtitle','context']) fields[key].value=c[key];fields.text.value=c.paragraphs.join('\n\n'); }
  function content() { return {title:fields.title.value.trim(),subtitle:fields.subtitle.value,context:fields.context.value,paragraphs:paragraphs(fields.text.value)}; }
  function dirty() { return editing && JSON.stringify(content())!==JSON.stringify({title:original().title,subtitle:original().subtitle,context:original().context,paragraphs:original().paragraphs}); }
  function problem(message) { error.textContent=message || '';error.hidden=!message; }
  function buttons() { edit.disabled=busy;cancel.disabled=busy;save.disabled=busy||stale;reload.disabled=busy;reload.hidden=!stale;for(const field of Object.values(fields)) field.disabled=busy;save.textContent=busy?'Saving…':'Save Story'; }
  function showEditor(value) { editing=value;panel.hidden=!value;reading.hidden=value;if(audioPanel)audioPanel.hidden=value;edit.hidden=value;if(value){audio?.pause();fields.text.focus();} }
  function render() {
   const c=original();page.querySelector('h1').textContent=c.title;page.querySelector('.story-heading p').textContent=c.subtitle;
   const context=doc.createElement('p');context.className='story-context';context.textContent=c.context;
   const body=doc.createElement('div');body.className='story-prose';for(const text of c.paragraphs){const p=doc.createElement('p');p.textContent=text;body.append(p);}reading.replaceChildren(context,body);
   const version=get('story-audio-version');if(version)version.hidden=saved.audio_matches_text===true;
   const heading=get('story-audio-heading');if(heading)heading.textContent=saved.audio_matches_text===true?'Listen to The Story':'Listen to the original recording';
  }
  async function request(method, body) {
   let response;
   try { response=await fetcher(base+'/api/story',{method,headers:{'Content-Type':'application/json','X-CSRF-Token':doc.querySelector('meta[name="csrf"]')?.content||''},...(body?{body:JSON.stringify(body)}:{})}); }
   catch (_) { const e=Error(method==='PUT'?'Could not confirm the save. Your draft is kept. Load the saved Story before trying again.':'Could not load the saved Story. Your draft is kept.');e.uncertain=method==='PUT';throw e; }
   let data;
   try { data=await response.json(); } catch (_) { const e=Error('Could not confirm the response. Your draft is kept. Load the saved Story to check.');e.uncertain=method==='PUT';throw e; }
   if(!response.ok){const e=Error(response.status===409?'The Story changed in another tab. Your draft is kept. Copy any edits you need before loading the saved Story.':data?.error||'Could not save The Story. Your draft is kept.');e.stale=response.status===409||response.status>=500;throw e;}
   return data;
  }
  async function submit() {
   if(busy||stale)return false;
   if(form.reportValidity && !form.reportValidity())return false;
   const draft=content();
   if(!draft.title||draft.title.length>100||draft.subtitle.length>200||draft.context.length>2000||!draft.paragraphs.length||draft.paragraphs.length>1000||draft.paragraphs.some(p=>p.length>20000)||draft.paragraphs.reduce((sum,p)=>sum+p.length,0)>500000){problem('Add a title and Story text. Keep the title under 100 characters and each paragraph under 20,000 characters.');return false;}
   busy=true;buttons();problem('');status.textContent='Saving your Story…';
   try {
    const result=await request('PUT',{revision:saved.revision,content:draft});
    if(!result||result.ok!==true||!Number.isInteger(result.revision)||result.revision<=saved.revision){const e=Error('Could not confirm the save. Your draft is kept. Load the saved Story to check.');e.uncertain=true;throw e;}
    saved={...saved,content:copy(draft),revision:result.revision,audio_matches_text:result.audio_matches_text===true};
    stale=false;render();showEditor(false);status.textContent='Story saved.';return true;
   } catch(failure){stale=Boolean(failure.stale||failure.uncertain);problem(failure.message);status.textContent='Your draft is still here.';return false;}
   finally{busy=false;buttons();}
  }
  async function loadSaved() {
   if(busy)return false;busy=true;buttons();problem('');
   try{const result=await request('GET');if(!result||!Number.isInteger(result.revision)||!result.content)throw Error('The saved Story is unavailable. Your draft is kept.');saved=result;stale=false;fill();render();status.textContent='Saved Story loaded. You can keep editing.';return true;}
   catch(failure){problem(failure.message);return false;}finally{busy=false;buttons();}
  }
  edit.onclick=()=>{if(busy)return;fill();stale=false;problem('');status.textContent='';buttons();showEditor(true);};
  cancel.onclick=()=>{if(busy)return;fill();stale=false;problem('');status.textContent='';buttons();showEditor(false);};
  reload.onclick=loadSaved;form.onsubmit=event=>{event.preventDefault();return submit();};
  const unload=event=>{if(dirty()){event.preventDefault();event.returnValue='';}};root.addEventListener?.('beforeunload',unload);
  fill();buttons();
  return {submit,loadSaved,dirty,destroy(){root.removeEventListener?.('beforeunload',unload);delete page.dataset.editorBound;}};
 }
 return {create,paragraphs};
});
