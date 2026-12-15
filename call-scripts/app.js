import { defaults } from './seeds.js';
import { collection, doc, getDocs, getDoc, setDoc } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';

const clone = x => JSON.parse(JSON.stringify(x));
// Firestore may return object keys in a different order; compare draft contents, not key order.
const draftSignature = x => JSON.stringify(x, (key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k,value[k]])) : value);
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stageLabel = s => (s.title || 'Без названия') + (s.situation && s.situation !== s.title ? ' — ' + s.situation : '');
const uid = () => 's_' + Math.random().toString(36).slice(2, 11);

export function mountCalls({root, db, admin, notify}) {
 let published = clone(defaults), drafts = [], scenario = null, history = [], current = '', draft = null, editing = '', preview = false, overlay = '', objection = -1, focusMode=true, editorTab='stages', savedDraft='';
 const stage = () => current==='__finish' ? {title:'Звонок завершён',text:'',note:'',result:'Самостоятельно зафиксируйте результат разговора и согласованные действия в CRM.',answers:[]} : scenario?.stages.find(x => x.id === current);
 const button = (action, label, cls='', extra='') => `<button type="button" class="cs-btn ${cls}" data-action="${action}" ${extra}>${esc(label)}</button>`;
 const field = (label, name, value, type='input') => `<label class="cs-label">${esc(label)}${type === 'textarea' ? `<textarea data-field="${name}">${esc(value)}</textarea>` : `<input data-field="${name}" value="${esc(value)}">`}</label>`;
 function stageOptions(selected) { return `<option value="">Выберите этап</option>`+draft.stages.map(s=>`<option value="${esc(s.id)}" ${s.id===selected?'selected':''}>${esc(stageLabel(s))}</option>`).join(''); }
 function syncEditor(){
 if(!draft||!root.querySelector('[data-editor]'))return;
 root.querySelectorAll('[data-scenario-field]').forEach(e=>draft[e.dataset.scenarioField]=e.value);
 if(editorTab==='stages'){
  const st=draft.stages.find(x=>x.id===editing); if(!st)return;
  root.querySelectorAll('[data-field]').forEach(e=>{const key=e.dataset.field;if(key==='situation'&&!Object.hasOwn(st,key)&&!e.value)return;st[key]=e.value;});
  st.answers=[...root.querySelectorAll('[data-answer]')].map(e=>({label:e.querySelector('[data-label]').value,next:e.querySelector('[data-next]').value}));
 }
 if(editorTab==='objections')draft.objections=[...root.querySelectorAll('[data-objection-edit]')].map(e=>({title:e.querySelector('[data-ob-title]').value,text:e.querySelector('[data-ob-text]').value,note:e.querySelector('[data-ob-note]').value}));
}
 function validate(d) {
   const errors=[]; if(!d.title.trim()) errors.push('Укажите название сценария.');
   const ids=new Set(d.stages.map(s=>s.id)); if(!ids.has(d.start)) errors.push('Выберите начальный этап.');
   for(const s of d.stages) {
     if(!s.title.trim()) errors.push('У этапа отсутствует название.');
     if(!s.text.trim() && !s.result.trim()) errors.push(`«${s.title}»: добавьте фразу или итоговую рекомендацию.`);
     if(!s.answers.length && !s.result.trim()) errors.push(`«${s.title}»: добавьте варианты ответов или итог.`);
     for(const a of s.answers) if(!a.label.trim() || !ids.has(a.next)) errors.push(`«${s.title}»: заполните ответ и выберите существующий следующий этап.`);
   }
   const canEnd=new Set(d.stages.filter(s=>s.result.trim()).map(s=>s.id));
   let size; do { size=canEnd.size; for(const s of d.stages) if(s.answers.some(a=>canEnd.has(a.next))) canEnd.add(s.id); } while(size!==canEnd.size);
   for(const s of d.stages) if(!canEnd.has(s.id)) errors.push(`«${s.title}»: нет пути к завершению звонка.`);
   return errors;
 }
 async function reload() {
   try { const snap=await getDocs(collection(db,'callScripts')); const map=new Map(defaults.map(x=>[x.id,clone(x)])); snap.forEach(d=>map.set(d.id,{...d.data(),id:d.id})); published=[...map.values()]; }
   catch(e) { notify('Не удалось загрузить сохранённые сценарии. Проверьте доступ Firebase.', 'error'); }
   if(admin) { try { const snap=await getDocs(collection(db,'callScriptDrafts')); drafts=snap.docs.map(d=>({...d.data(),id:d.id})); } catch(e) { notify('Не удалось загрузить черновики. Проверьте доступ Firebase.', 'error'); } }
 }
 function home(){
 scenario=null; history=[]; current=''; preview=false; overlay=''; draft=null; savedDraft=''; focusMode=true;
 document.body.classList.remove('cs-focus-mode');
 root.innerHTML=`<div class="cs-head cs-home-head"><div><p>Выберите сценарий. Ответ клиента определяет следующий шаг.</p></div>${admin?button('manage','Управление скриптами','cs-secondary'):''}</div><div class="cs-cards">${published.map((s,i)=>`<article class="cs-card"><div class="cs-card-icon">${i===0?'↻':'☎'}</div><h3>${esc(s.title)}</h3><p>${esc(s.description)}</p>${button('start','Начать звонок','cs-primary',`data-id="${esc(s.id)}"`)}</article>`).join('')}</div>`;
}
 function callView(){
 const s=stage(); if(!s){root.innerHTML='<p>Этап не найден.</p>'+button('home','К сценариям');return;}
 document.body.classList.toggle('cs-focus-mode',focusMode&&root.closest('.view')?.classList.contains('active'));
 const ended=!!s.result && !s.answers.length;
 const preparation=/подготовка|до звонка/i.test((s.title||'')+' '+(s.situation||''));
 const actionOnly=preparation||/недозвон|нет соединения/i.test(s.title||'');
 root.innerHTML=`<div class="cs-call"><div class="cs-call-chrome"><header class="cs-callbar"><div><div class="cs-eyebrow">${preview?'Предпросмотр':'Прозвоны клиентов'}</div><h2>${esc(scenario.title)}</h2></div><div class="cs-actions">${button('toggle-focus',focusMode?'Показать меню':'Режим звонка','cs-secondary')}${preview?button('back-editor','В редактор','cs-secondary'):button('home','Сменить сценарий','cs-secondary')}${button('reset','Новый звонок','cs-secondary')}${!ended?button('finish','Завершить','cs-danger'):''}</div></header>
 <nav class="cs-calltools" aria-label="Управление диалогом">${button('back','← Назад','cs-secondary',history.length?'':'disabled')}${button('timeline',`История${history.length?' · '+history.length:''}`,'cs-secondary')}${button('objections','Возражения','cs-tool-highlight')}${button('other','Другой ответ','cs-secondary')}${button('messages','Недозвон','cs-secondary')}${button('reference','Памятка','cs-secondary')}</nav></div><div class="cs-call-body">
 <article class="cs-panel cs-call-panel"><div class="cs-stage-title"><span class="cs-eyebrow">${s.result?'Итог разговора':'Этап '+(history.length+1)}</span><h3>${esc(s.title)}</h3></div>
 ${s.text?`<div class="cs-say"><span>${preparation?'ПЕРЕД ЗВОНКОМ':actionOnly?'ДЕЙСТВИЕ ОПЕРАТОРА':'СКАЖИТЕ КЛИЕНТУ'}</span><p>${esc(s.text)}</p></div>`:''}
 ${s.answers.length?`<div class="cs-response-head"><h4>${preparation?'Что дальше?':'Что ответил клиент?'}</h4><span>Клавиши 1–${Math.min(s.answers.length,9)}</span></div><div class="cs-answers cs-call-answers">${s.answers.map((a,i)=>`<button type="button" class="cs-btn cs-answer" data-action="answer" data-index="${i}">${i<9?`<kbd>${i+1}</kbd>`:''}<span>${esc(a.label)}</span></button>`).join('')}</div>`:''}
 ${s.note?`<div class="cs-note cs-call-note"><b>Подсказка:</b> ${esc(s.note)}</div>`:''}
 ${s.result?`<div class="cs-result"><b>Что сделать дальше</b><p>${esc(s.result)}</p></div>${button('reset','Начать новый звонок','cs-primary')}`:''}
 </article></div><footer class="cs-call-foot">${history.length?`Предыдущий этап: ${esc(history.at(-1).title)} · ${esc(history.at(-1).answer)}`:'Новый разговор'}</footer></div>${renderOverlay()}`;
 const search=root.querySelector('[data-search]'); if(search)search.focus();
}
 function renderOverlay(){
 if(!overlay)return '';
 let content='';
 const search=(placeholder)=>`<label class="cs-label cs-search-label">Поиск<input type="search" data-search placeholder="${esc(placeholder)}" autocomplete="off"></label><p class="cs-empty" data-empty hidden>Ничего не найдено. Попробуйте другое слово.</p>`;
 const item=(action,label,i,keywords='')=>`<button type="button" class="cs-btn cs-answer" data-action="${action}" data-index="${i}" data-filter="${esc(label+' '+keywords)}">${esc(label)}</button>`;
 if(overlay==='objections'){
  if(objection<0){
   const list=scenario.objections.map((o,i)=>({o,i}));
   const patterns=[/дорого|цен[аыу]/i,/ничего не надо|ничего не нужно|всё есть/i,/нет времени|занят/i,/поставщик/i,/не звоните/i];
   const quick=[]; for(const p of patterns){const found=list.find(({o,i})=>p.test(o.title)&&!quick.some(q=>q.i===i));if(found)quick.push(found)}
   const rest=list.filter(x=>!quick.some(q=>q.i===x.i));
   content=`<h3>Возражения</h3>${search('Например: дорого, поставщик, нет времени')}${quick.length?`<div data-filter-group><h4>Быстрый выбор</h4><div class="cs-answers">${quick.map(({o,i})=>item('open-objection',o.title,i,o.note)).join('')}</div></div>`:''}<div data-filter-group><h4>Все остальные</h4><div class="cs-answers">${rest.map(({o,i})=>item('open-objection',o.title,i,o.note)).join('')}</div></div>`;
  }else{
   const o=scenario.objections[objection];
   content=`<h3>${esc(o.title)}</h3><div class="cs-say"><span>СКАЖИТЕ КЛИЕНТУ</span><p>${esc(o.text)}</p></div><div class="cs-note">${esc(o.note)}</div><div class="cs-actions">${button('close','Продолжить разговор','cs-primary')}${button('objections','Все возражения','cs-secondary')}</div><label class="cs-label">Или перейти к другому этапу<select id="cs-ob-target"><option value="">Выберите этап</option>${scenario.stages.map(s=>`<option value="${esc(s.id)}">${esc(stageLabel(s))}</option>`).join('')}</select></label>${button('ob-go','Перейти','cs-secondary')}`;
  }
 }
 if(overlay==='messages')content=`<h3>Сообщения при недозвоне</h3><p>Перед отправкой проверьте наличие необходимого основания и согласия.${scenario.id==='refusals'?' Тексты для базы отказов подготовлены как проект: согласуйте их перед использованием.':''}</p>${['messenger','sms'].map(k=>`<div class="cs-note"><b>${k==='sms'?'СМС':'Мессенджер'}</b><p>${esc(scenario[k]||'Шаблон пока не добавлен администратором.')}</p>${scenario[k]?button('copy','Копировать','cs-secondary',`data-key="${k}"`):''}</div>`).join('')}`;
 if(overlay==='reference')content=`<h3>Памятка оператора</h3><div class="cs-reference">${esc(scenario.reference||'Памятка пока не добавлена.')}</div>`;
 if(overlay==='other')content=`<h3>Другой ответ клиента</h3>${search('Найти этап по названию') }<div data-filter-group class="cs-answers">${scenario.stages.map(s=>`<button type="button" class="cs-btn cs-answer" data-action="other-go" data-id="${esc(s.id)}" data-filter="${esc(stageLabel(s))}">${esc(stageLabel(s))}</button>`).join('')}</div>`;
 if(overlay==='timeline')content=`<h3>Ход разговора</h3>${history.length?history.map((h,i)=>`<button type="button" data-action="history" data-index="${i}" class="cs-history-item"><b>${i+1}. ${esc(h.title)}</b><span>${esc(h.answer)}</span></button>`).join(''):'<p>Пока нет пройденных этапов.</p>'}<div class="cs-current">Сейчас: ${esc(stage()?.title)}</div>`;
 return `<div class="cs-overlay"><div class="cs-dialog" role="dialog" aria-modal="true" aria-label="${overlay==='timeline'?'Ход разговора':'Помощь оператору'}"><div class="cs-dialog-top">${button('close','Закрыть ✕','cs-secondary')}</div>${content}</div></div>`;
}
 function manage(){document.body.classList.remove('cs-focus-mode');scenario=null;preview=false;draft=null;savedDraft='';const all=new Map(published.map(s=>[s.id,s]));drafts.forEach(s=>{if(!all.has(s.id))all.set(s.id,s)});root.innerHTML=`<div class="cs-head"><div><h2>Управление скриптами</h2><p>Изменения попадут к сотрудникам после публикации.</p></div>${button('home','К сценариям','cs-secondary')}</div><div class="cs-stack">${[...all.values()].map(s=>`<div class="cs-manage-row"><div><b>${esc(s.title)}</b><p>${esc(s.description)}${published.some(p=>p.id===s.id)?'':' · Черновик'}</p></div>${button('edit','Редактировать','cs-secondary',`data-id="${esc(s.id)}"`)}</div>`).join('')}${button('create','+ Создать сценарий','cs-primary')}</div>`;}
 function editor(){
 document.body.classList.remove('cs-focus-mode');
 const s=draft.stages.find(x=>x.id===editing);if(!s)return;
 const oldScroll=root.querySelector('.cs-stage-list')?.scrollTop||0;
 const tabs=[['stages','Этапы и переходы'],['settings','Настройки'],['objections','Возражения'],['messages','Сообщения и памятка']];
 let panel='';
 if(editorTab==='settings')panel=`<div class="cs-panel cs-editor-panel"><h3>Настройки сценария</h3><label class="cs-label">Название<input data-scenario-field="title" value="${esc(draft.title)}"></label><label class="cs-label">Описание<textarea data-scenario-field="description">${esc(draft.description)}</textarea></label><label class="cs-label">Первый этап<select data-scenario-field="start">${stageOptions(draft.start)}</select></label></div>`;
 if(editorTab==='stages')panel=`<div class="cs-edit-layout"><aside class="cs-history cs-editor-sidebar"><div class="cs-stage-list-head"><strong>Этапы · ${draft.stages.length}</strong>${button('add-stage','+ Добавить','cs-secondary')}</div><label class="cs-label cs-search-label"><input type="search" data-search placeholder="Найти этап" aria-label="Поиск этапа"></label><div class="cs-stage-list">${draft.stages.map(st=>button('select-stage',stageLabel(st),'cs-stage '+(st.id===editing?'selected':''),`data-id="${esc(st.id)}" data-filter="${esc(stageLabel(st))}"`)).join('')}<p data-empty hidden>Этапы не найдены.</p></div></aside><div class="cs-panel cs-editor-panel"><div class="cs-stage-title"><div class="cs-eyebrow">Редактирование этапа</div><h3>${esc(stageLabel(s))}</h3></div><div class="cs-form-grid">${field('Название этапа','title',s.title)}${field('Ситуация (уточнение названия)','situation',s.situation||'')}</div>${field('Фраза или действие оператора','text',s.text,'textarea')}<h4>Варианты ответа и переходы</h4><div class="cs-stack">${s.answers.map((a,i)=>`<div data-answer class="cs-answer-edit"><label class="cs-label">Ответ клиента<input data-label placeholder="Ответ клиента" value="${esc(a.label)}"></label><label class="cs-label">Следующий этап<select data-next>${stageOptions(a.next)}</select></label>${button('delete-answer','Удалить','cs-secondary',`data-index="${i}"`)}</div>`).join('')}</div>${button('add-answer','+ Добавить ответ','cs-secondary')}<div class="cs-form-grid">${field('Подсказка оператору','note',s.note,'textarea')}${field('Итог и рекомендации (для завершающего этапа)','result',s.result,'textarea')}</div>${draft.stages.length>1?button('delete-stage','Удалить этап','cs-danger'):''}</div></div>`;
 if(editorTab==='objections')panel=`<div class="cs-panel cs-editor-panel"><div class="cs-head"><h3>Возражения · ${draft.objections.length}</h3>${button('add-objection','+ Добавить возражение','cs-primary')}</div>${draft.objections.map((o,i)=>`<div class="cs-ob-edit" data-objection-edit><label class="cs-label">Возражение<input data-ob-title placeholder="Возражение" value="${esc(o.title)}"></label><label class="cs-label">Ответ оператору<textarea data-ob-text>${esc(o.text)}</textarea></label><label class="cs-label">Следующее действие<textarea data-ob-note>${esc(o.note)}</textarea></label>${button('delete-objection','Удалить возражение','cs-secondary',`data-index="${i}"`)}</div>`).join('')}</div>`;
 if(editorTab==='messages')panel=`<div class="cs-panel cs-editor-panel"><h3>Шаблоны недозвона и памятка</h3><label class="cs-label">Сообщение для мессенджера<textarea data-scenario-field="messenger">${esc(draft.messenger)}</textarea></label><label class="cs-label">Короткое СМС<textarea data-scenario-field="sms">${esc(draft.sms)}</textarea></label><label class="cs-label">Памятка<textarea data-scenario-field="reference" rows="10">${esc(draft.reference)}</textarea></label></div>`;
 root.innerHTML=`<div data-editor class="cs-editor"><header class="cs-editor-header"><div class="cs-head"><div><div class="cs-eyebrow">Редактор сценария</div><h2>${esc(draft.title||'Новый сценарий')}</h2></div><div class="cs-actions">${button('manage','Назад к списку','cs-secondary')}${button('save','Сохранить черновик','cs-secondary')}${button('preview','Предпросмотр','cs-secondary')}${button('publish','Опубликовать','cs-primary')}</div></div><div class="cs-editor-tabs" role="group" aria-label="Разделы редактора">${tabs.map(([id,title])=>button('editor-tab',title,'cs-tab '+(editorTab===id?'selected':''),`data-id="${id}" aria-pressed="${editorTab===id}"`)).join('')}</div></header>${panel}</div>`;
 const list=root.querySelector('.cs-stage-list');if(list)list.scrollTop=oldScroll;
}
 root.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-action]'); if(!btn)return;
  const action=btn.dataset.action, id=btn.dataset.id, index=Number(btn.dataset.index); if(root.querySelector('[data-editor]')) syncEditor();
  try {
   if(action==='home'){if(scenario&&!stage()?.result&&!confirm('Завершить текущий звонок и сменить сценарий?'))return;home();}
   if(action==='start'){scenario=clone(published.find(x=>x.id===id));current=scenario.start;history=[];focusMode=true;overlay='';callView();window.scrollTo(0,0);}
   if(action==='answer'){const a=stage().answers[index];history.push({id:current,title:stage().title,answer:a.label});current=a.next;callView();}
   if(action==='other'){overlay='other';callView();}
   if(action==='other-go'){history.push({id:current,title:stage().title,answer:'Другой ответ'});current=id;overlay='';callView();}
   if(action==='history'){current=history[index].id;history=history.slice(0,index);overlay='';callView();}
   if(action==='back'&&history.length){current=history.pop().id;callView();}
   if(action==='reset'){if(!stage()?.result&&!confirm('Начать новый звонок? Текущий диалог будет очищен.'))return;history=[];current=scenario.start;overlay='';callView();}
   if(action==='finish'){if(!confirm('Завершить текущий звонок?'))return;history.push({id:current,title:stage().title,answer:'Завершить звонок'});current='__finish';overlay='';callView();}
   if(action==='toggle-focus'){focusMode=!focusMode;callView();window.scrollTo(0,0);}
   if(action==='timeline'){overlay='timeline';callView();}
   if(action==='objections'){overlay='objections';objection=-1;callView();}
   if(action==='open-objection'){objection=index;callView();}
   if(action==='ob-go'){const target=root.querySelector('#cs-ob-target').value;if(target){history.push({id:current,title:stage().title,answer:'Возражение: '+scenario.objections[objection].title});current=target;overlay='';callView();}}
   if(action==='messages'||action==='reference'){overlay=action;callView();}
   if(action==='close'){overlay='';callView();}
   if(action==='copy'){await navigator.clipboard.writeText(scenario[btn.dataset.key]);notify('Сообщение скопировано');}
   if(action==='manage'){if(!admin)return;if(draft&&draftSignature(draft)!==savedDraft&&!confirm('Есть несохранённые изменения. Выйти из редактора?'))return;manage();}
   if(action==='create'){if(!admin)return;const first=uid();draft={id:uid(),title:'Новый сценарий',description:'',start:first,stages:[{id:first,title:'Первый этап',text:'',note:'',result:'',answers:[]}],objections:[],messenger:'',sms:'',reference:''};editing=first;editorTab='settings';savedDraft='';editor();}
   if(action==='edit'){if(!admin)return;const saved=await getDoc(doc(db,'callScriptDrafts',id));draft=saved.exists()?{...saved.data(),id}:clone(published.find(x=>x.id===id));editing=draft.start;editorTab='stages';savedDraft=draftSignature(draft);editor();}
   if(action==='editor-tab'){editorTab=id;editor();}
   if(action==='select-stage'){editing=id;editor();}
   if(action==='add-stage'){const st={id:uid(),title:'Новый этап',text:'',note:'',result:'',answers:[]};draft.stages.push(st);editing=st.id;editor();}
   if(action==='delete-stage'){if(!confirm('Удалить этап? Ссылки на него потребуется исправить.'))return;draft.stages=draft.stages.filter(s=>s.id!==editing);if(draft.start===editing)draft.start=draft.stages[0].id;editing=draft.stages[0].id;editor();}
   if(action==='add-answer'){draft.stages.find(x=>x.id===editing).answers.push({label:'',next:''});editor();}
   if(action==='delete-answer'){draft.stages.find(x=>x.id===editing).answers.splice(index,1);editor();}
   if(action==='add-objection'){draft.objections.push({title:'',text:'',note:''});editor();}
   if(action==='delete-objection'){draft.objections.splice(index,1);editor();}
   if(action==='save'){if(!admin)return;await setDoc(doc(db,'callScriptDrafts',draft.id),draft);savedDraft=draftSignature(draft);await reload();notify('Черновик сохранён');}
   if(action==='preview'){if(!admin)return;const errors=validate(draft);if(errors.length){alert('Исправьте перед просмотром:\n• '+errors.join('\n• '));return;}scenario=clone(draft);preview=true;history=[];current=scenario.start;focusMode=true;overlay='';callView();window.scrollTo(0,0);}
   if(action==='back-editor'){scenario=null;preview=false;overlay='';editor();window.scrollTo(0,0);}
   if(action==='publish'){if(!admin)return;const errors=validate(draft);if(errors.length){alert('Исправьте перед публикацией:\n• '+errors.join('\n• '));return;}await setDoc(doc(db,'callScriptDrafts',draft.id),draft);await setDoc(doc(db,'callScripts',draft.id),draft);await reload();notify('Сценарий опубликован');manage();}
  } catch(err){console.error(err);notify('Действие не выполнено: '+(err.message||'ошибка доступа'), 'error');}
 });

 root.addEventListener('input',e=>{
  if(!e.target.matches('[data-search]'))return;
  const query=e.target.value.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
  const scope=e.target.closest('.cs-dialog,.cs-editor-sidebar')||root;
  let visible=0;
  scope.querySelectorAll('[data-filter]').forEach(item=>{const match=item.dataset.filter.toLocaleLowerCase('ru').replace(/ё/g,'е').includes(query);item.hidden=!match;if(match)visible++;});
  scope.querySelectorAll('[data-filter-group]').forEach(group=>group.hidden=![...group.querySelectorAll('[data-filter]')].some(item=>!item.hidden));
  const empty=scope.querySelector('[data-empty]');if(empty)empty.hidden=visible>0;
 });
 document.addEventListener('keydown',e=>{
  if(!scenario||!root.closest('.view')?.classList.contains('active')||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
  if(e.key==='Escape'&&overlay){e.preventDefault();overlay='';callView();return;}
  if(overlay||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
  if(/^[1-9]$/.test(e.key)){
   const btn=root.querySelector('[data-action="answer"][data-index="'+(Number(e.key)-1)+'"]');
   if(btn){e.preventDefault();btn.click();}
  }
 });
 window.addEventListener('beforeunload',e=>{
  if(root.querySelector('[data-editor]'))syncEditor();
  if((scenario&&!preview&&!stage()?.result)||(draft&&draftSignature(draft)!==savedDraft)){e.preventDefault();e.returnValue='';}
 });
 home(); reload().then(()=>{if(!scenario&&!draft&&root.querySelector('[data-action="start"]'))home();});
 return { open:()=>{if(scenario){callView();return;}if(draft&&root.querySelector('[data-editor]'))return;if(root.querySelector('[data-action="create"]')){reload().then(()=>{if(!scenario&&!draft&&root.querySelector('[data-action="create"]'))manage();});return;}home();reload().then(()=>{if(!scenario&&!draft&&root.querySelector('[data-action="start"]'))home();});} };
}
