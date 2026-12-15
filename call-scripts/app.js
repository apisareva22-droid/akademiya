import { defaults } from './seeds.js';
import { collection, doc, getDocs, getDoc, setDoc } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';

const clone = x => JSON.parse(JSON.stringify(x));
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stageLabel = s => (s.title || 'Без названия') + (s.situation && s.situation !== s.title ? ' — ' + s.situation : '');
const uid = () => 's_' + Math.random().toString(36).slice(2, 11);

export function mountCalls({root, db, admin, notify}) {
 let published = clone(defaults), drafts = [], scenario = null, history = [], current = '', draft = null, editing = '', preview = false, overlay = '', objection = -1;
 const stage = () => current==='__finish' ? {title:'Звонок завершён',text:'',note:'',result:'Самостоятельно зафиксируйте результат разговора и согласованные действия в CRM.',answers:[]} : scenario?.stages.find(x => x.id === current);
 const button = (action, label, cls='', extra='') => `<button type="button" class="cs-btn ${cls}" data-action="${action}" ${extra}>${esc(label)}</button>`;
 const field = (label, name, value, type='input') => `<label class="cs-label">${esc(label)}${type === 'textarea' ? `<textarea data-field="${name}">${esc(value)}</textarea>` : `<input data-field="${name}" value="${esc(value)}">`}</label>`;
 function stageOptions(selected) { return `<option value="">Выберите этап</option>`+draft.stages.map(s=>`<option value="${esc(s.id)}" ${s.id===selected?'selected':''}>${esc(stageLabel(s))}</option>`).join(''); }
 function syncEditor() {
   if (!draft || !root.querySelector('[data-editor]')) return;
   root.querySelectorAll('[data-scenario-field]').forEach(e=>draft[e.dataset.scenarioField]=e.value);
   const s=draft.stages.find(x=>x.id===editing); if (!s) return;
   root.querySelectorAll('[data-field]').forEach(e=>s[e.dataset.field]=e.value);
   s.answers=[...root.querySelectorAll('[data-answer]')].map(e=>({label:e.querySelector('[data-label]').value,next:e.querySelector('[data-next]').value}));
   draft.objections=[...root.querySelectorAll('[data-objection-edit]')].map(e=>({title:e.querySelector('[data-ob-title]').value,text:e.querySelector('[data-ob-text]').value,note:e.querySelector('[data-ob-note]').value}));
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
 function home() {
   scenario=null; history=[]; current=''; preview=false; overlay='';
   root.innerHTML=`<div class="cs-head"><div><h2>Прозвоны клиентов</h2><p>Выберите сценарий. Во время звонка отмечайте ответы клиента — следующий шаг откроется автоматически.</p></div>${admin?button('manage','Управление скриптами','cs-secondary'):''}</div><div class="cs-cards">${published.map(s=>`<article class="cs-card"><div class="cs-card-icon">☎</div><h3>${esc(s.title)}</h3><p>${esc(s.description)}</p>${button('start','Начать звонок','cs-primary',`data-id="${esc(s.id)}"`)}</article>`).join('')}</div>`;
 }
 function callView() {
   const s=stage(); if(!s){root.innerHTML='<p>Этап не найден. Вернитесь к выбору сценария.</p>'+button('home','К сценариям');return;}
   root.innerHTML=`<div class="cs-head"><div><div class="cs-eyebrow">${preview?'ПРЕДВАРИТЕЛЬНЫЙ ПРОСМОТР':'СЦЕНАРИЙ ЗВОНКА'}</div><h2>${esc(scenario.title)}</h2></div><div class="cs-actions">${preview?button('back-editor','Вернуться в редактор','cs-secondary'):button('home','Сменить сценарий','cs-secondary')}${button('reset','Новый звонок','cs-secondary')}</div></div><div class="cs-layout"><aside class="cs-history"><strong>Ход разговора</strong>${history.length?history.map((h,i)=>`<button data-action="history" data-index="${i}" class="cs-history-item"><b>${esc(h.title)}</b><span>${esc(h.answer)}</span></button>`).join(''):'<p>Здесь появятся пройденные этапы.</p>'}<div class="cs-current">${esc(s.title)}</div></aside><div class="cs-content"><div class="cs-tools">${button('back','← Назад','cs-secondary',history.length?'':'disabled')}${button('objections','Возражения','cs-secondary')}${button('other','Другой ответ','cs-secondary')}${button('messages','Недозвон','cs-secondary')}${button('reference','Памятка','cs-secondary')}${button('finish','Завершить звонок','cs-secondary')}</div><div class="cs-panel"><div class="cs-eyebrow">${s.result?'ИТОГ РАЗГОВОРА':'ТЕКУЩИЙ ЭТАП'}</div><h3>${esc(s.title)}</h3>${s.text?`<div class="cs-say"><span>СКАЖИТЕ ИЛИ СДЕЛАЙТЕ</span><p>${esc(s.text)}</p></div>`:''}${s.note?`<div class="cs-note"><b>Подсказка оператору</b><br>${esc(s.note)}</div>`:''}${s.result?`<div class="cs-result"><b>Что сделать дальше</b><p>${esc(s.result)}</p></div>${button('reset','Начать новый звонок','cs-primary')}`:''}${s.answers.length?`<h4>Что ответил клиент?</h4><div class="cs-answers">${s.answers.map((a,i)=>button('answer',a.label,'cs-answer',`data-index="${i}"`)).join('')}</div>`:''}</div></div></div>${renderOverlay()}`;
 }
 function renderOverlay(){
  if(!overlay)return '';
  let content='';
  if(overlay==='objections') content=objection<0?`<h3>Возражения</h3><p>Выберите ситуацию, чтобы увидеть подсказку.</p><div class="cs-answers">${scenario.objections.map((o,i)=>button('open-objection',o.title,'cs-answer',`data-index="${i}"`)).join('')}</div>`:`<h3>${esc(scenario.objections[objection].title)}</h3><div class="cs-say"><span>ОТВЕТ КЛИЕНТУ</span><p>${esc(scenario.objections[objection].text)}</p></div><div class="cs-note">${esc(scenario.objections[objection].note)}</div>${button('objections','Все возражения','cs-secondary')}<label class="cs-label">Перейти к этапу<select id="cs-ob-target"><option value="">Выберите этап</option>${scenario.stages.map(s=>`<option value="${esc(s.id)}">${esc(stageLabel(s))}</option>`).join('')}</select></label>${button('ob-go','Перейти','cs-primary')}`;
  if(overlay==='messages') content=`<h3>Сообщения при недозвоне</h3><p>Перед отправкой проверьте наличие необходимого основания и согласия.${scenario.id==='refusals'?' Тексты для базы отказов подготовлены как проект: согласуйте их перед использованием.':''}</p>${['messenger','sms'].map(k=>`<div class="cs-note"><b>${k==='sms'?'СМС':'Мессенджер'}</b><p>${esc(scenario[k] || 'Шаблон пока не добавлен администратором.')}</p>${scenario[k]?button('copy','Копировать','cs-secondary',`data-key="${k}"`):''}</div>`).join('')}`;
  if(overlay==='reference')content=`<h3>Памятка оператора</h3><div class="cs-reference">${esc(scenario.reference || 'Памятка пока не добавлена.')}</div>`;
  if(overlay==='other')content=`<h3>Другой ответ клиента</h3><p>Выберите подходящий следующий этап или завершите разговор.</p><div class="cs-answers">${scenario.stages.map(s=>button('other-go',stageLabel(s),'cs-answer',`data-id="${esc(s.id)}"`)).join('')}</div>`;
  return `<div class="cs-overlay"><div class="cs-dialog" role="dialog" aria-modal="true"><div class="cs-dialog-top">${button('close','Закрыть ✕','cs-secondary')}</div>${content}</div></div>`;
 }
 function manage(){scenario=null;preview=false;const all=new Map(published.map(s=>[s.id,s]));drafts.forEach(s=>{if(!all.has(s.id))all.set(s.id,s)});root.innerHTML=`<div class="cs-head"><div><h2>Управление скриптами</h2><p>Изменения попадут к сотрудникам после публикации.</p></div>${button('home','К сценариям','cs-secondary')}</div><div class="cs-stack">${[...all.values()].map(s=>`<div class="cs-manage-row"><div><b>${esc(s.title)}</b><p>${esc(s.description)}${published.some(p=>p.id===s.id)?'':' · Черновик'}</p></div>${button('edit','Редактировать','cs-secondary',`data-id="${esc(s.id)}"`)}</div>`).join('')}${button('create','+ Создать сценарий','cs-primary')}</div>`;}
 function editor(){
  const s=draft.stages.find(x=>x.id===editing); if(!s)return;
  root.innerHTML=`<div data-editor><div class="cs-head"><div><div class="cs-eyebrow">РЕДАКТОР СЦЕНАРИЯ</div><h2>${esc(draft.title || 'Новый сценарий')}</h2></div><div class="cs-actions">${button('manage','Назад к списку','cs-secondary')}${button('save','Сохранить черновик','cs-secondary')}${button('preview','Предпросмотр','cs-secondary')}${button('publish','Опубликовать','cs-primary')}</div></div><div class="cs-edit-layout"><aside class="cs-history"><strong>Этапы</strong>${draft.stages.map(st=>button('select-stage',stageLabel(st),'cs-stage '+(st.id===editing?'selected':''),`data-id="${esc(st.id)}"`)).join('')}${button('add-stage','+ Добавить этап','cs-secondary')}</aside><div class="cs-panel"><h3>Сценарий</h3><label class="cs-label">Название<input data-scenario-field="title" value="${esc(draft.title)}"></label><label class="cs-label">Описание<textarea data-scenario-field="description">${esc(draft.description)}</textarea></label><label class="cs-label">Первый этап<select data-scenario-field="start">${stageOptions(draft.start)}</select></label><hr><h3>Текущий этап</h3>${field('Название этапа','title',s.title)}${field('Ситуация (уточнение названия)','situation',s.situation || '')}${field('Фраза или действие оператора','text',s.text,'textarea')}${field('Подсказка оператору','note',s.note,'textarea')}${field('Итог и рекомендации (для завершающего этапа)','result',s.result,'textarea')}<h4>Варианты ответа и переходы</h4><div class="cs-stack">${s.answers.map((a,i)=>`<div data-answer class="cs-answer-edit"><input data-label placeholder="Ответ клиента" value="${esc(a.label)}"><select data-next>${stageOptions(a.next)}</select>${button('delete-answer','Удалить','cs-secondary',`data-index="${i}"`)}</div>`).join('')}</div>${button('add-answer','+ Добавить ответ','cs-secondary')}${draft.stages.length>1?button('delete-stage','Удалить этап','cs-danger'):''}<hr><details><summary>Возражения и сообщения</summary><h4>Возражения</h4>${draft.objections.map((o,i)=>`<div class="cs-ob-edit" data-objection-edit><input data-ob-title placeholder="Возражение" value="${esc(o.title)}"><textarea data-ob-text placeholder="Ответ оператору">${esc(o.text)}</textarea><textarea data-ob-note placeholder="Следующее действие">${esc(o.note)}</textarea>${button('delete-objection','Удалить возражение','cs-secondary',`data-index="${i}"`)}</div>`).join('')}${button('add-objection','+ Добавить возражение','cs-secondary')}<label class="cs-label">Сообщение для мессенджера<textarea data-scenario-field="messenger">${esc(draft.messenger)}</textarea></label><label class="cs-label">Короткое СМС<textarea data-scenario-field="sms">${esc(draft.sms)}</textarea></label><label class="cs-label">Памятка<textarea data-scenario-field="reference">${esc(draft.reference)}</textarea></label></details></div></div></div>`;
 }
 root.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-action]'); if(!btn)return;
  const action=btn.dataset.action, id=btn.dataset.id, index=Number(btn.dataset.index); if(root.querySelector('[data-editor]')) syncEditor();
  try {
   if(action==='home'){if(scenario&&history.length&&!stage()?.result&&!confirm('Завершить текущий звонок и сменить сценарий?'))return;home();}
   if(action==='start'){scenario=clone(published.find(x=>x.id===id));current=scenario.start;history=[];callView();}
   if(action==='answer'){const a=stage().answers[index];history.push({id:current,title:stage().title,answer:a.label});current=a.next;callView();}
   if(action==='other'){overlay='other';callView();}
   if(action==='other-go'){history.push({id:current,title:stage().title,answer:'Другой ответ'});current=id;overlay='';callView();}
   if(action==='history'){current=history[index].id;history=history.slice(0,index);callView();}
   if(action==='back'&&history.length){current=history.pop().id;callView();}
   if(action==='reset'){if(history.length&&!stage()?.result&&!confirm('Начать новый звонок? Текущий диалог будет очищен.'))return;history=[];current=scenario.start;overlay='';callView();}
   if(action==='finish'){if(!confirm('Завершить текущий звонок?'))return;history.push({id:current,title:stage().title,answer:'Завершить звонок'});current='__finish';overlay='';callView();}
   if(action==='objections'){overlay='objections';objection=-1;callView();}
   if(action==='open-objection'){objection=index;callView();}
   if(action==='ob-go'){const target=root.querySelector('#cs-ob-target').value;if(target){history.push({id:current,title:stage().title,answer:'Возражение: '+scenario.objections[objection].title});current=target;overlay='';callView();}}
   if(action==='messages'||action==='reference'){overlay=action;callView();}
   if(action==='close'){overlay='';callView();}
   if(action==='copy'){await navigator.clipboard.writeText(scenario[btn.dataset.key]);notify('Сообщение скопировано');}
   if(action==='manage'){if(!admin)return;manage();}
   if(action==='create'){if(!admin)return;const first=uid();draft={id:uid(),title:'Новый сценарий',description:'',start:first,stages:[{id:first,title:'Первый этап',text:'',note:'',result:'',answers:[]}],objections:[],messenger:'',sms:'',reference:''};editing=first;editor();}
   if(action==='edit'){if(!admin)return;const saved=await getDoc(doc(db,'callScriptDrafts',id));draft=saved.exists()?{...saved.data(),id}:clone(published.find(x=>x.id===id));editing=draft.start;editor();}
   if(action==='select-stage'){editing=id;editor();}
   if(action==='add-stage'){const st={id:uid(),title:'Новый этап',text:'',note:'',result:'',answers:[]};draft.stages.push(st);editing=st.id;editor();}
   if(action==='delete-stage'){if(!confirm('Удалить этап? Ссылки на него потребуется исправить.'))return;draft.stages=draft.stages.filter(s=>s.id!==editing);if(draft.start===editing)draft.start=draft.stages[0].id;editing=draft.stages[0].id;editor();}
   if(action==='add-answer'){draft.stages.find(x=>x.id===editing).answers.push({label:'',next:''});editor();}
   if(action==='delete-answer'){draft.stages.find(x=>x.id===editing).answers.splice(index,1);editor();}
   if(action==='add-objection'){draft.objections.push({title:'',text:'',note:''});editor();}
   if(action==='delete-objection'){draft.objections.splice(index,1);editor();}
   if(action==='save'){if(!admin)return;await setDoc(doc(db,'callScriptDrafts',draft.id),draft);await reload();notify('Черновик сохранён');}
   if(action==='preview'){if(!admin)return;const errors=validate(draft);if(errors.length){alert('Исправьте перед просмотром:\n• '+errors.join('\n• '));return;}scenario=clone(draft);preview=true;history=[];current=scenario.start;callView();}
   if(action==='back-editor'){scenario=null;preview=false;editor();}
   if(action==='publish'){if(!admin)return;const errors=validate(draft);if(errors.length){alert('Исправьте перед публикацией:\n• '+errors.join('\n• '));return;}await setDoc(doc(db,'callScriptDrafts',draft.id),draft);await setDoc(doc(db,'callScripts',draft.id),draft);await reload();notify('Сценарий опубликован');manage();}
  } catch(err){console.error(err);notify('Действие не выполнено: '+(err.message||'ошибка доступа'), 'error');}
 });
 home(); reload().then(()=>{if(!scenario&&!draft&&root.querySelector('[data-action="start"]'))home();});
 return { open:()=>{draft=null;home();reload().then(()=>{if(!scenario&&!draft&&root.querySelector('[data-action="start"]'))home();});} };
}
