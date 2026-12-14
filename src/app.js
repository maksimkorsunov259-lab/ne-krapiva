import * as M from './model.js';
import * as DB from './storage.js';
import * as V from './views.js';
import {bindSuggestions} from './suggestions.js';
import {esc,btn,field,area,select,check,roles,roleLabel,human,card,form,values,restore,author,emergencyCopy} from './ui.js';
import {setupRuntime,installApp,checkUpdate,offlineStatus,version,appURL} from './runtime.js';
const $=s=>document.querySelector(s),main=$('#main'),dialog=$('#overlay'),body=$('#dialog-body');
let state=M.empty(),ready=false,route='diary',planOrigin='guide',day=M.today(),from=M.shift(M.today(),-27),to=M.today(),questionId='',mainMeta={},modalMeta={},modalStack=[],dirty=false,loading=false;
let queue=Promise.resolve(),draftTimer,toastTimer,pendingImport=null;
const urls=new Map(),channel='BroadcastChannel' in window?new BroadcastChannel(DB.DB_NAME):null;
const p=()=>M.patient(state,state.activePatient);
const navIcons={"diary": "<path d=\"M4 4h6c2 0 2 2 2 2s0-2 2-2h6v16h-6c-2 0-2 1-2 1s0-1-2-1H4ZM12 6v15\"/>", "control": "<path d=\"M4 3v18h17M8 16v-5m5 5V7m5 9V3\"/>", "factors": "<circle cx=\"6\" cy=\"6\" r=\"3\"/><circle cx=\"18\" cy=\"6\" r=\"3\"/><circle cx=\"12\" cy=\"18\" r=\"3\"/><path d=\"m8 8 3 7m5-7-3 7M9 6h6\"/>", "guide": "<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"3\"/><path d=\"M9 8h6m-6 4h6m-6 4h4\"/>"};
const tabs=[['diary','▤','Дневник'],['control','▥','Контроль'],['factors','◇','Факторы'],['guide','▧','Памятка']];
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,5500);}
function failure(e,f=null){const message=e?.message||'Не удалось выполнить действие.';const target=f?.querySelector('.form-error');if(target){target.hidden=false;target.textContent=message;target.scrollIntoView({block:'nearest'});}else toast(message);if(e?.code==='CONFLICT'){$('#storage-error').hidden=false;$('#storage-error').innerHTML='Дневник изменён в другой вкладке. Ваш текст остаётся на экране. '+btn('Перечитать данные','reload-state','','outline');}}
function commit(change){const task=queue.then(async()=>{if(!ready)throw Error('Хранилище недоступно. Запись не сохранена.');const next=M.clone(state);const changes=await change(next)||{};const saved=await DB.write(next,state.revision,changes);state=saved;channel?.postMessage({revision:saved.revision});return saved;});queue=task.catch(()=>{});return task;}
function syncIntake(f,draft=null){
 const old=f._meta?.id?M.own(state,'intakes',p().id).find(r=>r.id===f._meta.id):null;
 const date=f.elements.date.value,list=f.elements.planId,selected=draft?.planId??list.value;
 const opts=V.intakeOptions(state,p(),date,old);
 list.replaceChildren(...opts.map(([value,label])=>new Option(label,value)));
 list.value=opts.some(x=>x[0]===selected)?selected:'';
 const skip=f.elements.status.value==='skipped';
 for(const control of f.querySelectorAll('.intake-quantity input,.intake-quantity button'))control.disabled=skip;
}
function attachForms(root,meta){for(const f of root.querySelectorAll('form')){f._meta={...meta};if(f.id==='range-form')continue;const key=f.id+':'+(meta.id||meta.date||route)+(f.id==='assessment-form'?':'+questionId:'');const drafts=p()?M.own(state,'drafts',p().id):[];
 let draft=drafts.find(x=>x.key===key);
 // Before the merge, unsaved new events were keyed by the screen they came from.
 if(!draft&&meta.date&&!meta.id&&['intake-form','edema-form','factor-form','photo-form'].includes(f.id)){
  draft=drafts.find(x=>x.values.date===meta.date&&['today','diary','factors'].some(source=>x.key===f.id+':'+source));
 }
 f._key=draft?.key||key;
 if(draft){restore(f,draft.values);f._dirty=true;dirty=true;if(f.elements.uasDraftVersion){
 const activeVersion=V.tool('uas7').languageVersion.version, previous=draft.values.q_itch;
 if(draft.values.uasDraftVersion!==activeVersion&&['2','3'].includes(previous)){
  f.elements.uasPreviousItch.value=previous;f.elements.q_itch.value='';
 }
 f.elements.uasDraftVersion.value=activeVersion;
}}
 if(f.id==='intake-form'||f.id==='factor-form')bindSuggestions(f);
 if(f.id==='intake-form'){if(draft?.values?.explicitStatusForm!=='1'&&draft&&!meta.id)f.elements.status.value='';f.elements.explicitStatusForm.value='1';syncIntake(f,draft?.values);}}conditional(root);}
function saveDrafts(){clearTimeout(draftTimer);const patientId=p()?.id;if(!patientId)return Promise.resolve();const forms=[...document.querySelectorAll('form')].filter(f=>f._dirty&&f._key&&!['profile-form','range-form'].includes(f.id));if(!forms.length)return Promise.resolve();const snapshots=forms.map(f=>({f,key:f._key,values:values(f)}));return commit(s=>{for(const snap of snapshots){const old=M.own(s,'drafts',patientId).find(x=>x.key===snap.key);M.put(s,'drafts',{id:old?.id||M.uid(),patientId,key:snap.key,values:snap.values});}}).then(()=>{for(const x of snapshots)if(JSON.stringify(values(x.f))===JSON.stringify(x.values))x.f._dirty=false;});}
function clearDraft(s,f){if(f._key)s.drafts=s.drafts.filter(x=>!(x.patientId===state.activePatient&&x.key===f._key));}
function hasDirty(){return dirty||!!document.querySelector('form[data-unsaved="true"]');}
async function go(next,selectedDate){await saveDrafts();await queue;if(selectedDate)day=selectedDate;if(dialog.open){dialog.close();modalStack=[];}route=next;dirty=false;render();window.scrollTo({top:0,behavior:'instant'});}
function focusDiarySection(id){
 const heading=document.getElementById(id);
 if(!heading)return;
 heading.focus({preventScroll:true});
 heading.scrollIntoView({block:'center'});
}
async function openDay(date){
 await go('diary',date);
 focusDiarySection('daily-title');
}
function header(){const patient=p();
 const activeTab=({report:'diary',plans:planOrigin,questionnaire:'control',data:'guide'})[route]||route;
 document.querySelector('[data-family-empty]').hidden=!ready||(patient&&['days','intakes','edema','factors','assessments','photos'].some(k=>M.own(state,k,patient.id).length>0));
 const options=state.patients.map(x=>`<option value="${esc(x.id)}" ${x.id===state.activePatient?'selected':''}>${esc(x.name)}${x.dob?', '+FamilyCalendar.birthDate(x.dob):''}</option>`).join('');
 $('#patientbar').innerHTML=`<div class="patientrow family-patient-row">
  <label for="patient-select">Пациент<select id="patient-select" aria-label="Выбрать пациента" ${options?'':'disabled'}>${options||'<option value="">Новый пациент</option>'}</select></label>
  ${btn('Пациенты','patients','','outline')}
 </div>`;
 $('#navigation').innerHTML=tabs.map(([id,icon,title])=>`<button data-action="route" data-route="${id}" ${activeTab===id?'aria-current="page"':''}><span aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${navIcons[id]}</svg></span>${title}</button>`).join('');}
function render(){header();mainMeta={};const patient=p();if(!ready){main.innerHTML=card('<h2>Не удалось открыть дневник</h2><p>Данные не сбрасываются. Проверьте доступность хранилища браузера и повторите открытие.</p>'+btn('Повторить','boot')+btn('Срочная помощь','emergency','','full danger'));return;}
if(!patient&&!['guide','data'].includes(route)){main.innerHTML=card('<h2>НеКрапива</h2><p>Начните с профиля. Все записи останутся на этом устройстве.</p>'+btn('Создать профиль пациента','profile','','full'));return;}
if(route==='diary'){main.innerHTML=V.diary(state,patient,day,from,to);const r=M.own(state,'days',patient.id).find(x=>x.date===day);mainMeta={id:r?.id,date:day,expected:r?.updatedAt};}
else if(route==='control')main.innerHTML=V.control(state,patient);
else if(route==='factors')main.innerHTML=V.factors(state,patient,from,to);
else if(route==='guide')main.innerHTML=V.guide();
else if(route==='plans')main.innerHTML=V.plans(state,patient,planOrigin);
else if(route==='data')main.innerHTML=V.data(state,patient,version);
else if(route==='report')main.innerHTML=V.report(state,patient,from,to);
else if(route==='questionnaire'){main.innerHTML=V.back('Контроль','control')+V.questionnaire(patient,questionId,day);mainMeta={date:day,questionId};}
else main.innerHTML=V.guide();attachForms(main,mainMeta);loadImages(main);if(route==='data')offlineStatus().then(t=>{const el=$('#offline-status');if(el)el.textContent=t;});reminder();}
function reminder(){if(route!=='diary'||!p()?.reminders)return;const settings=p().reminders,notes=[];if(settings.daily&&!M.own(state,'days',p().id).some(x=>x.date===M.today())&&new Date().toTimeString().slice(0,5)>=(settings.time||'20:00'))notes.push('Сегодня ещё нет суточной записи.');if(settings.questionnaires){for(const item of NKAgePolicy.select(M.context(p())).selected.filter(x=>['uct','aect4w','aect3m'].includes(x.id))){const latest=M.own(state,'assessments',p().id).filter(x=>x.instrumentId===item.id).sort((a,b)=>b.date.localeCompare(a.date))[0];if(!latest||latest.date<=M.shift(M.today(),item.id==='aect3m'?-90:-28))notes.push('Можно заполнить '+item.tool.name+' за соответствующий период.');}}if(notes.length)main.insertAdjacentHTML('afterbegin',`<div class="notice">${notes.map(esc).join('<br>')}</div>`);}
function stylePatientsDialog(){
 const patients=!!body.querySelector('.family-patients-list');
 dialog.classList.toggle('family-patients-dialog',patients);
 dialog.querySelector('.dialoghead').classList.toggle('family-patients-head',patients);
 dialog.querySelector('[data-action=close]').classList.toggle('family-patients-back',patients);
 body.classList.toggle('family-patients-body',patients);
}
function show(title,html,meta={}){if(dialog.open){const fragment=document.createDocumentFragment();while(body.firstChild)fragment.append(body.firstChild);modalStack.push({title:$('#dialog-title').textContent,fragment,meta:modalMeta});}$('#dialog-title').textContent=title;body.innerHTML=html;stylePatientsDialog();modalMeta=meta;attachForms(body,meta);if(!dialog.open)dialog.showModal();dialog.scrollTop=0;loadImages(body);}
async function close(){const file=[...body.querySelectorAll('input[type=file]')].some(x=>x.files.length);if(file&&!confirm('Фотография ещё не сохранена. Закрыть форму без неё?'))return;const profile=body.querySelector('#profile-form');if(profile?._dirty&&!confirm('Закрыть профиль без сохранения изменений?'))return;await saveDrafts();if(modalStack.length){const old=modalStack.pop();$('#dialog-title').textContent=old.title;body.replaceChildren(old.fragment);stylePatientsDialog();modalMeta=old.meta;}else{dialog.close();body.replaceChildren();modalMeta={};}dirty=[...document.querySelectorAll('form')].some(f=>f.dataset.unsaved==='true');}
async function loadImages(root){for(const img of root.querySelectorAll('[data-photo]')){const id=img.dataset.photo;try{let u=urls.get(id);if(!u){const blob=await DB.imageBlob(id);if(!blob){img.alt='Фотография недоступна в этой копии';continue;}u=URL.createObjectURL(blob);urls.set(id,u);}img.src=u;}catch{img.alt='Не удалось открыть фотографию';}}}
function getRow(table,id){const r=state[table]?.find(x=>x.id===id&&x.patientId===p()?.id);if(!r)throw Error('Запись этого пациента не найдена.');return r;}
function patientRequired(){if(!p())throw Error('Сначала добавьте пациента.');return p();}
function conditional(root=document){for(const select of root.querySelectorAll('select[name^=q_]')){let hint=select.parentElement.querySelector('.answer-hint');if(!hint){hint=document.createElement('span');hint.className='answer-hint hint';select.after(hint);}const text=select.selectedOptions[0]?.textContent||'';hint.textContent=select.value&&text.length>45?text:'';hint.hidden=!hint.textContent;}const sw=root.querySelector('[name="swelling"]:checked')?.value;for(const el of root.querySelectorAll('[data-swelling-detail]'))el.hidden=sw!=='yes';const presence=root.querySelector('[name="q_presence"]')?.value;for(const el of root.querySelectorAll('[data-aas-detail]'))el.hidden=presence!=='yes';
 for(const notice of root.querySelectorAll('[data-uas-draft-review]')){
  const f=notice.closest('form'),old=f.elements.uasPreviousItch.value;
  const label=V.definition('uas24-legacy').questions.find(q=>q.id==='itch').options.find(o=>String(o.value)===old)?.label;
  notice.hidden=!label||!!f.elements.q_itch.value;
  notice.textContent=label?'В черновике был ответ по прежней формулировке: «'+label+'». Уточните выраженность зуда по обновлённым вариантам.':'';
 }
 for(const notice of root.querySelectorAll('[data-edema-review]')){
  const form=notice.closest('form'),patientId=p()?.id,date=form?.querySelector('[name=date]')?.value;
  const base={patientId,date};
  const daily=M.own(state,'days',patientId).find(r=>r.date===date);
  const aas=M.own(state,'assessments',patientId).find(r=>r.date===date&&r.instrumentId==='aas24');
  notice.hidden=!M.edemaMismatch(form.id==='day-form'?{...base,swelling:sw}:daily,
   form.id==='assessment-form'?{...base,instrumentId:'aas24',answers:{presence}}:aas);
 }
}
function askDelete(table,id){const r=getRow(table,id);show('Удалить запись?',`<p>${esc(table==='photos'?'Фотография':V.tableNames[table]||'Запись')}, ${human(r.date)}</p><p>После удаления запись не попадёт в отчёт и расчёты. Восстановить её можно только из ранее сохранённой резервной копии.</p>${btn('Удалить запись','confirm-delete',`data-table="${table}" data-id="${id}"`,'danger')}`);}
function showPatients(){
 const cards=state.patients.map(patient=>{
  const active=patient.id===state.activePatient;
  const id=`data-id="${esc(patient.id)}"`;
  const details=patient.dob?'Дата рождения: '+FamilyCalendar.birthDate(patient.dob):'Дата рождения не указана';
  return `<article class="card family-patients-card">
   <h3>${esc(patient.name)}</h3><p class="family-patients-details">${details}</p>
   <div class="family-patients-actions">
    ${btn(active?'Выбран':'Выбрать','switch',id+(active?' disabled':''),'family-patients-back')}
    ${btn('Изменить профиль','profile',id,'family-patients-outline')}
    ${btn('Удалить профиль','delete-patient',id+' data-origin="patients"','family-patients-danger')}
   </div>
  </article>`;
 }).join('');
 show('Пациенты',`<div class="family-patients-list">${cards||'<p>Пока нет пациентов.</p>'}</div>
  <div class="family-patients-footer">${btn('Добавить пациента','profile','','family-patients-primary')}</div>`);
}
async function actions(action,el){const id=el.dataset.id;
const entryDate=route==='diary'?day:M.today();
switch(action){
case 'route':await go(el.dataset.route);break;
case 'boot':await boot();break;
case 'close':await close();break;
case 'about':show('О приложении',V.about());break;
case 'emergency':{const plan=p()?M.own(state,'emergency',p().id)[0]:null;show('Срочная помощь',emergencyCopy+card(`<h3>Индивидуальный план врача</h3>${plan?`<p class="muted">${human(plan.date)}</p><p class="preserve">${esc(plan.text)}</p>${plan.photoId?`<img class="photo-large" data-photo="${plan.photoId}" alt="Фото индивидуального плана">`:''}`:'<p>План пока не добавлен. Его отсутствие не должно задерживать обращение за помощью.</p>'}`));break;}
case 'current-profile':await actions('profile',{dataset:{id:p()?.id}});break;
case 'patients':showPatients();break;
case 'switch':await switchPatient(id);break;
case 'profile':{await saveDrafts();const patient=id?M.patient(state,id):null;show(patient?'Изменить профиль':'Новый пациент',V.profile(patient||{}),{id:patient?.id,expected:patient?.updatedAt});break;}
case 'plans':planOrigin=route==='diary'?'diary':'guide';await go('plans');break;
case 'current-date':await openDay(M.today());break;
case 'plan':patientRequired();show(id?'Изменить назначение':'Новое назначение',V.planForm(p(),id?getRow('plans',id):{}),{id});break;
case 'intake':patientRequired();show('Приём препарата',V.intakeForm(state,p(),{date:entryDate}),{date:entryDate});break;
case 'edema':patientRequired();show('Эпизод отёка',V.edemaForm({date:entryDate}),{date:entryDate});break;
case 'factor':patientRequired();show('Обстоятельство (раздражитель)',V.factorForm({date:entryDate}),{date:entryDate});break;
case 'photo':patientRequired();show('Добавить фотографию',form('photo-form',`${field('Дата','date',entryDate,'date',`required max="${M.today()}"`)}${field('Фотография','image','','file','accept="image/png,image/jpeg,image/webp" required')}${field('Подпись','caption','','text','maxlength="300"')}<p class="hint">До 5 МБ. Фотография хранится только на устройстве.</p><button type="submit" class="full">Сохранить фотографию</button>`),{date:entryDate});break;
case 'emergency-edit':{patientRequired();const r=M.own(state,'emergency',p().id)[0];show('Экстренный план врача',form('emergency-form',`${field('Дата плана','date',r?.date||M.today(),'date','required')}${area('План врача','text',r?.text)}${field('Фото документа — необязательно','image','','file','accept="image/png,image/jpeg,image/webp"')}${r?.photoId?check('Удалить сохранённое фото','removePhoto'):''}<button type="submit" class="full">Сохранить план</button>`),{id:r?.id,expected:r?.updatedAt});break;}
case 'edit':{const r=getRow(el.dataset.table,id);if(el.dataset.table==='days'){await openDay(r.date);}else{const renderers={intakes:()=>V.intakeForm(state,p(),r),edema:()=>V.edemaForm(r),factors:()=>V.factorForm(r)};show('Изменить запись',renderers[el.dataset.table](),{id:r.id,expected:r.updatedAt});}break;}
case 'delete':askDelete(el.dataset.table,id);break;
case 'confirm-delete':{await saveDrafts();const table=el.dataset.table;const record=getRow(table,id);
 await commit(s=>M.removeRecord(s,table,record.patientId,id));if(table==='photos'&&urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id);}dialog.close();modalStack=[];body.replaceChildren();render();toast('Запись удалена');break;}
case 'questionnaire':{patientRequired();await saveDrafts();if(id==='uas7'){await openDay(M.today());break;}questionId=id;day=M.today();await go('questionnaire');break;}
case 'instrument':show('Об инструменте',V.instrument(id));break;
case 'assessment':{const r=getRow('assessments',id);show('Сохранённая оценка',card(`<h3>${esc(V.tool(r.instrumentId)?.name||r.instrumentId)}, ${r.result.score}</h3><p>${human(r.date)}, ${esc(roleLabel(r.respondentRole))}</p><p>${esc(r.period)}; возраст ${r.ageAtAssessment} лет</p><p>${esc(r.interpretation?.text||'')}</p><p class="preserve">${esc(V.answerText(r))}</p><p class="caption">${esc(r.instrumentVersion)}, ${esc(r.language)}</p>${btn('Удалить ошибочную оценку','delete',`data-table="assessments" data-id="${r.id}"`,'outline danger')}`));break;}
case 'range':{to=M.today();const dates=['days','intakes','edema','factors','assessments','photos'].flatMap(k=>M.own(state,k,p().id).map(x=>x.date)).sort();from=el.dataset.days==='all'?(dates[0]||to):M.shift(to,1-Number(el.dataset.days));await go(route);if(route==='diary')focusDiarySection('history-title');break;}
case 'storage-status':{const estimate=await navigator.storage?.estimate?.();const kept=await navigator.storage?.persist?.();$('#storage-info').textContent=(estimate?`Используется примерно ${Math.round(estimate.usage/1048576*10)/10} МБ. `:'')+(kept?'Браузер предоставил устойчивое хранение. Резервная копия всё равно нужна.':'Устойчивое хранение не гарантировано. Регулярно сохраняйте резервную копию.');break;}
case 'delete-patient':{
 const target=M.patient(state,id||$('[name="deletePatient"]')?.value);
 if(!target)throw Error('Выберите профиль для удаления.');
 const origin=el.dataset.origin==='patients'?'patients':'settings';
 show('Удалить профиль?',`<p>Будут удалены профиль <strong>${esc(target.name)}</strong>, его записи, назначения, фотографии и черновики на этом устройстве.</p><p>Другие пациенты сохранятся.</p><div class="row">${btn('Отмена','close','','outline')}${btn('Удалить профиль','confirm-patient-delete',`data-id="${target.id}" data-origin="${origin}"`,'danger')}</div>`);
 break;
}
case 'confirm-patient-delete':{
 if(!M.patient(state,id))throw Error('Профиль не найден.');
 const wasActive=state.activePatient===id,fromList=el.dataset.origin==='patients';
 await saveDrafts();
 let removed=[];
 await commit(s=>{removed=M.erasePatient(s,id);return {remove:removed};});
 for(const key of removed)if(urls.has(key)){URL.revokeObjectURL(urls.get(key));urls.delete(key);}
 dialog.close();body.replaceChildren();modalStack=[];modalMeta={};dirty=false;
 if(wasActive){day=M.today();if(route==='questionnaire')route='control';}
 render();if(fromList)showPatients();toast('Дневник пациента удалён');break;
}
case 'backup':await prepareBackup();break;
case 'download-backup':download(pendingImport.blob,'НеКрапива-'+M.today()+'.json');toast('Файл передан браузеру для сохранения');break;
case 'confirm-import':await importBackup(el.dataset.mode==='replace');break;
case 'print':{const questions=$('#questions-form');if(questions&&values(questions).text!==(M.own(state,'questions',p().id)[0]?.text||''))await submit(questions);await saveDrafts();await queue;await preparePrint();window.print();break;}
case 'install':await installApp(toast);break;
case 'check-update':await checkUpdate(toast);break;
case 'share':show('Открыть «НеКрапива» на другом устройстве',card(`<p>Отсканируйте QR-код или откройте адрес. Дневник пациента при этом не передаётся.</p><img src="./assets/app-qr.png" class="app-qr" alt="QR-код страницы НеКрапива" width="220" height="220"><p><a href="${esc(appURL)}">${esc(appURL)}</a></p>${btn('Скопировать адрес','copy-url')}`));break;
case 'copy-url':await navigator.clipboard.writeText(appURL);toast('Адрес скопирован');break;
case 'reload-state':{await queue;state=await DB.read();$('#storage-error').hidden=true;header();toast('Данные перечитаны. Текст формы сохранён на экране. Проверьте его перед сохранением.');break;}
}}
async function switchPatient(id){if(!M.patient(state,id))throw Error('Пациент не найден');await saveDrafts();await commit(s=>{s.activePatient=id;});dirty=false;day=M.today();if(dialog.open){dialog.close();modalStack=[];}if(route==='questionnaire')route='control';render();}
function answersFrom(f,def){const d=new FormData(f),a={};for(const q of def.questions){const v=d.get('q_'+q.id);if(q.type==='multi')a[q.id]=d.getAll('q_'+q.id);else a[q.id]=v===null||v===''?null:q.type==='presence'?v:Number(v);}if(def.id==='aas24'&&a.presence!=='yes')for(const k of Object.keys(a))if(k!=='presence')delete a[k];return a;}
function recordBase(f,v){if(!M.dateOK(v.date)||v.date>M.today())throw Error('Проверьте дату: запись не может относиться к будущему.');return {id:f._meta?.id||M.uid(),patientId:patientRequired().id,date:v.date};}
async function submit(f){if(f.id==='range-form'){const v=values(f);M.period(state,p().id,v.from,v.to);if(v.to>M.today())throw Error('Окончание периода не может быть в будущем.');from=v.from;to=v.to;await go(route);if(route==='diary')focusDiarySection('history-title');return;}
await saveDrafts();
const v=values(f),meta=f._meta||{};let changes={},nextRoute=null,keepMain=false;
if(f.id==='profile-form'){if(!v.name?.trim())throw Error('Укажите имя или обозначение пациента.');if(v.dob&&(!M.dateOK(v.dob)||v.dob>M.today()))throw Error('Проверьте дату рождения.');const patientId=meta.id||M.uid(),changingPatient=patientId!==state.activePatient;await commit(s=>{const old=M.patient(s,patientId)||{};M.put(s,'patients',{...old,id:patientId,name:v.name.trim(),dob:v.dob||'',respondent:v.respondent||'',diagnoses:new FormData(f).getAll('diagnoses'),confirmed:!!v.confirmed,wheals:v.wheals||'',itch:v.itch||'',recurrentEdema:v.recurrentEdema||'',angio:v.recurrentEdema==='yes',onset:v.onset||'',pregnancy:!!v.pregnancy,lactation:!!v.lactation,notes:v.notes||''},meta.expected??null);s.activePatient=patientId;});if(changingPatient)day=M.today();nextRoute='diary';}
else if(f.id==='day-form'){const base=recordBase(f,v),ctx=M.context(p(),v.date,v.respondent||''),previous=meta.id?getRow('days',meta.id):null,uas=M.dayUAS(p(),v.date,previous),answers=uas.locked?(previous.answers||{}):uas.show?answersFrom(f,V.definition(uas.definitionId)):{};const uasRecord=uas.locked?(previous.uasRecord||null):uas.show?(NKAgePolicy.record('uas7',answers,ctx).record||null):null;await commit(s=>{M.saveDay(s,{...base,answers,context:ctx,uasDefinitionId:uas.show?uas.definitionId:null,uasRecord,swelling:v.swelling||'',swellingText:v.swelling==='yes'?(v.swellingText||''):'',description:v.description||'',comment:v.comment||'',expected:meta.expected??null});clearDraft(s,f);});day=v.date;nextRoute='diary';}
else if(f.id==='assessment-form'){const base=recordBase(f,v),id=meta.questionId||questionId,t=V.tool(id),answers=answersFrom(f,V.definition(t.definitionId)),ctx=M.context(p(),v.date,v.respondent),scored=NKAgePolicy.record(id,answers,ctx);if(!Number.isFinite(scored.score))throw Error(scored.details||'Не хватает ответов или данных о применимости. Черновик можно сохранить, перейдя в другой раздел.');await commit(s=>{const old=M.own(s,'assessments',p().id).find(x=>x.instrumentId===scored.record.instrumentId&&x.date===v.date);if(old)throw Error('За эту дату уже сохранена такая оценка. Если она ошибочна, удалите её в дневнике перед новой записью.');M.put(s,'assessments',{...scored.record,...base});clearDraft(s,f);});nextRoute='control';}
else if(f.id==='plan-form'){await commit(s=>{const prev=meta.id?getRow('plans',meta.id):null;M.savePlan(s,{patientId:p().id,drug:v.drug,dose:v.dose,schedule:v.schedule,start:v.start,end:v.end,note:v.note,lineage:prev?.lineage,supersedes:prev?.id});clearDraft(s,f);});nextRoute='plans';}
else if(f.id==='intake-form'){const base=recordBase(f,v);if(!['taken','skipped','unknown'].includes(v.status))throw Error('Укажите, что произошло с приёмом препарата.');if(!v.drug?.trim())throw Error('Укажите название препарата.');await commit(s=>{const old=meta.id?M.own(s,'intakes',base.patientId).find(r=>r.id===meta.id):null;const plan=M.resolveIntakePlan(s,base.patientId,base.date,v.planId,old);const skipped=v.status==='skipped';M.put(s,'intakes',{...base,drug:v.drug.trim(),status:v.status,time:v.time,amount:skipped?'':v.amount||'',unit:skipped?'':v.unit||'',note:v.note,planId:plan?.id||null,planSnapshot:plan},meta.expected??null);clearDraft(s,f);});}
else if(f.id==='edema-form'||f.id==='factor-form'){const base=recordBase(f,v),table=f.id==='edema-form'?'edema':'factors';
 if(table==='factors'){
  v.name=v.name.trim();
  if(!v.name)throw Error('Выберите обстоятельство или впишите свой вариант.');
 }
 await commit(s=>{M.put(s,table,{...v,...base},meta.expected??null);clearDraft(s,f);});}
else if(f.id==='photo-form'){const file=f.querySelector('[name=image]').files[0];await DB.checkImage(file);const base=recordBase(f,v);await commit(s=>{M.put(s,'photos',{...base,caption:v.caption,mime:file.type,size:file.size,kind:'symptoms'});clearDraft(s,f);return {add:[{id:base.id,blob:file}]};});}
else if(f.id==='emergency-form'){if(!M.dateOK(v.date))throw Error('Проверьте дату плана.');const old=M.own(state,'emergency',p().id)[0],file=f.querySelector('[name=image]').files[0];if(file)await DB.checkImage(file);await commit(s=>{let photoId=old?.photoId||null;const add=[],remove=[];if((file||v.removePhoto)&&photoId){remove.push(photoId);s.photos=s.photos.filter(x=>x.id!==photoId);photoId=null;}if(file){photoId=M.uid();s.photos.push({id:photoId,patientId:p().id,date:v.date,mime:file.type,size:file.size,kind:'emergency',caption:'Экстренный план врача'});add.push({id:photoId,blob:file});}M.put(s,'emergency',{id:old?.id||M.uid(),patientId:p().id,date:v.date,text:v.text,photoId},meta.expected??null);clearDraft(s,f);return {add,remove};});}
else if(f.id==='questions-form'){await commit(s=>{const old=M.own(s,'questions',p().id)[0];M.put(s,'questions',{id:old?.id||M.uid(),patientId:p().id,text:v.text});clearDraft(s,f);});keepMain=true;const d=M.period(state,p().id,from,to);$('#report-content').innerHTML=V.reportContent(state,p(),d);}
else if(f.id==='reminders-form'){await commit(s=>{const patient=M.patient(s,p().id);patient.reminders={daily:!!v.daily,time:v.time||'20:00',questionnaires:!!v.questionnaires};clearDraft(s,f);});keepMain=true;}
else throw Error('Неизвестная форма.');
f._dirty=false;f.dataset.unsaved='false';dirty=false;clearTimeout(draftTimer);if(dialog.open){dialog.close();modalStack=[];body.replaceChildren();}if(nextRoute)route=nextRoute;if(!keepMain)render();toast('Сохранено на этом устройстве');}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
async function prepareBackup(){await saveDrafts();await queue;const selected=$('[name=backupPatients]').value,include=$('[name=backupPhotos]').checked,ids=selected==='all'?state.patients.map(x=>x.id):[selected];const snapshot=M.subset(state,ids,include);if(!snapshot.patients.length)throw Error('Добавьте пациента перед созданием копии.');const images=[];for(const photo of snapshot.photos){const blob=await DB.imageBlob(photo.id);if(!blob)throw Error('Не удалось прочитать фотографию. Копия не сформирована: повторите или исключите фотографии.');images.push({id:photo.id,data:await DB.toDataURL(blob)});}const blob=new Blob([JSON.stringify({format:M.FORMAT,schema:M.SCHEMA,appVersion:version,exportedAt:new Date().toISOString(),state:snapshot,images})],{type:'application/json'});pendingImport={blob};show('Резервная копия готова',`<p>Пациентов: ${snapshot.patients.length}. Записей: ${['days','intakes','edema','factors','assessments'].reduce((n,k)=>n+snapshot[k].length,0)}. Фотографий: ${images.length}.</p><p>Размер: ${(blob.size/1048576).toFixed(2)} МБ.</p><p class="hint">Файл содержит личные сведения. Сохраните его в доступном только вам месте. Черновики в резервную копию не входят.</p>${btn('Скачать JSON','download-backup','','full')}`);}
async function inspectImport(input){
 const file=input.files[0];
 pendingImport=null;
 if(!file)return;if(file.size>200*1048576)throw Error('Файл превышает 200 МБ.');let data;try{data=JSON.parse(await file.text());}catch{throw Error('Не удалось прочитать JSON.');}if(data.format!==M.FORMAT||data.schema!==M.SCHEMA)throw Error('Это не резервная копия «НеКрапива» поддерживаемой версии.');const incoming=M.validateState(data.state);if(!Array.isArray(data.images)||data.images.length!==incoming.photos.length)throw Error('Состав фотографий не совпадает с данными копии.');const metadata=new Map(incoming.photos.map(photo=>[photo.id,photo]));
 const images=[];
 for(const x of data.images){const photo=metadata.get(x.id);if(!photo)throw Error('Некорректный список фотографий.');metadata.delete(x.id);const blob=await DB.fromDataURL(x.data);if(blob.type!==photo.mime)throw Error('Не совпадает формат фотографии.');images.push({id:x.id,blob});}
 if(!input.isConnected||input.files[0]!==file)return;
 pendingImport={incoming,images};const matches=incoming.patients.filter(x=>M.patient(state,x.id));show('Проверка резервной копии',`<p>Пациентов: ${incoming.patients.length}. Фотографий: ${images.length}.</p><p>${incoming.patients.map(x=>esc(x.name)).join('<br>')}</p><p>Добавление создаст отдельные дневники и сохранит существующие.</p>${btn('Добавить отдельными пациентами','confirm-import','data-mode="add"','full')}${matches.length?`<p class="notice">Замена полностью заменит существующие дневники с совпадающими идентификаторами: ${matches.map(x=>esc(x.name)).join(', ')}. Их более новые записи будут удалены.</p>${btn('Заменить совпадающие дневники','confirm-import','data-mode="replace"','full danger')}`:''}`);}
async function importBackup(replace){if(!pendingImport?.incoming)throw Error('Сначала выберите файл.');const {incoming,images}=pendingImport;await commit(s=>{const result=M.mergeBackup(s,incoming,replace);return {remove:result.removed,add:images.map(x=>({id:result.map.get(x.id)||x.id,blob:x.blob}))};});for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();pendingImport=null;await close();day=M.today();route='data';render();toast('Резервная копия восстановлена');}
async function preparePrint(){const selected=[...main.querySelectorAll('[name=reportPhotos]:checked')].map(x=>x.value),photos=M.period(state,p().id,from,to).photos.filter(x=>selected.includes(x.id));$('#report-images').innerHTML=photos.length?'<h2>Выбранные фотографии</h2>'+V.photos(photos):'';await loadImages($('#report-images'));await Promise.all([...$('#report-images').querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));}
main.addEventListener('click', async event => {
 const button = event.target.closest('.family-calendar button');
 if (!button) return;
 try {
  if (button.hasAttribute('data-week-records')) { focusDiarySection('history-title'); return; }
  const date = button.dataset.day;
  if (date === day || !M.dateOK(date) || date > M.today()) return;
  await saveDrafts();
  day = date;
  dirty = false;
  render();
  main.querySelector('.family-calendar [aria-pressed="true"]').focus({preventScroll:true});
 } catch (err) { failure(err); }
});
document.addEventListener('click',async e=>{const el=e.target.closest('[data-action]');if(!el)return;e.preventDefault();if(el.disabled)return;try{await actions(el.dataset.action,el);}catch(err){failure(err);}});
document.addEventListener('submit',async e=>{if(!(e.target instanceof HTMLFormElement))return;e.preventDefault();const f=e.target,b=f.querySelector('[type=submit]');if(b?.disabled)return;if(b)b.disabled=true;try{await submit(f);}catch(err){failure(err,f);}finally{if(b)b.disabled=false;}});
document.addEventListener('input',e=>{const f=e.target.form;if(!f||f.id==='range-form'||e.target.matches('[data-day-date]'))return;f._dirty=true;f.dataset.unsaved='true';dirty=true;clearTimeout(draftTimer);draftTimer=setTimeout(()=>saveDrafts().catch(e=>failure(e,f)),600);});
document.addEventListener('change',async e=>{try{if(e.target.id==='patient-select'){if(e.target.value && e.target.value!==state.activePatient)await switchPatient(e.target.value);return;}if(e.target.name==='importFile'){await inspectImport(e.target);return;}if(e.target.matches('[data-day-date]')){const next=e.target.value;e.target.value=day;if(!M.dateOK(next)||next>M.today())throw Error('Проверьте дату.');await saveDrafts();day=next;dirty=false;render();return;}if(e.target.form?.id==='intake-form'&&['date','status'].includes(e.target.name))syncIntake(e.target.form);if(e.target.name==='q_presence'&&e.target.value!=='yes'){for(const input of e.target.form.querySelectorAll('[data-aas-detail] input,[data-aas-detail] select')){if(input.type==='checkbox')input.checked=false;else input.value='';}}conditional();}catch(err){failure(err);}});
dialog.addEventListener('cancel',e=>{e.preventDefault();close().catch(failure);});
window.addEventListener('beforeunload',e=>{if([...document.querySelectorAll('form')].some(f=>f._dirty)||[...document.querySelectorAll('input[type=file]')].some(x=>x.files.length&&x.name==='image')){e.preventDefault();e.returnValue='';}});
channel?.addEventListener('message',async e=>{if(e.data.revision<=state.revision)return;if(hasDirty()||dialog.open){$('#storage-error').hidden=false;$('#storage-error').innerHTML='В другой вкладке изменились записи. '+btn('Перечитать данные','reload-state','','outline');return;}await queue;state=await DB.read();render();});
async function boot(){try{state=await DB.read();ready=true;$('#storage-error').hidden=true;render();}catch(e){ready=false;render();$('#storage-error').textContent='Не удалось прочитать локальные данные. Они не удалены. '+e.message;$('#storage-error').hidden=false;}}

$('#author').innerHTML=author()+`<footer class="family-author-footer">${btn('О приложении','about','','link')}<p>© 2026 Коршунов Максим Александрович. Все права защищены.</p><p>Дневник не заменяет назначение и консультацию врача.</p></footer>`;
setupRuntime({toast,canUpdate:()=>!hasDirty(),flush:saveDrafts});
await boot();
