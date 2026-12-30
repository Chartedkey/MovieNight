'use strict';
function nDuration(n) { return `${Math.floor(n/60)} ч ${String(n%60).padStart(2,'0')} мин`; }
function nConfig() { if(!ui.nightEdit){ui.nightEdit=JSON.parse(JSON.stringify(ui.state.nightDraft||NightPlanner.defaults()));ui.nightEditing=ui.nightEdit.editingNightId||null;}return ui.nightEdit; }
function nOptions(options,value) { return options.map(([v,t])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(t)}</option>`).join(''); }
function nField(label,key,options,value,index=null) { return `<label class="nfield">${label}<select data-night-field="${key}" ${index===null?'':`data-night-index="${index}"`}>${nOptions(options,value)}</select></label>`; }
function nSelect(key,i){const c=nConfig();return NightPlanner.candidates(ui.state,c,c.slots[i]).filter(f=>!(c.rejectedFilms||[]).includes(f.key));}
async function nSave(){const c=JSON.parse(JSON.stringify(nConfig()));ui.nightSaving=(ui.nightSaving||Promise.resolve()).catch(()=>{}).then(async()=>{ui.state=await call('saveNightDraft',c);});await ui.nightSaving;}
async function nRemoveFilter(index,field) {
  if(ui.nightBusy)return;
  const slot=nConfig().slots[index];
  if(['attention','weight','genre','region','country'].includes(field))slot[field]='any';
  else if(field==='geography'){slot.region='any';slot.country='any';}
  else return;
  ui.nightMessage=null;await nSave();render();
}
function nDiagnostics(index,analysis=null){
  const c=nConfig(),d=analysis||NightPlanner.analyzeCandidates(ui.state,c,c.slots[index]);
  if(d.rows.length)return `<div class="sub">Подходящих фильмов: ${d.rows.length}</div>`;
  const labels={attention:'Не учитывать внимание',weight:'Не учитывать нагрузку',genre:'Любой жанр',region:'Любой кинематограф',country:'Любая страна',geography:'Любые страна и кинематограф'};
  return `<div class="notice"><div>Подходящих фильмов нет. После выбора источника и режиссёров осталось: ${d.scope}.</div><ul>${d.reasons.map(r=>`<li>${esc(r.label)}: ${r.count}</li>`).join('')}</ul>${d.reasons.length>1?'<div class="sub">Один фильм может не подходить по нескольким причинам.</div>':''}<div class="row">${Object.keys(d.fixable).filter(f=>labels[f]).map(f=>`<button class="mini" ${ui.nightBusy?'disabled':''} data-a="${on(()=>nRemoveFilter(index,f))}">${labels[f]} (вариантов: ${d.fixable[f]})</button>`).join('')}<button class="mini" data-a="${on(()=>{ui.modal={type:'night-characters',index,query:''};render();})}">Расставить отметки для этого места</button></div></div>`;
}
async function nGenerate(index=null){if(ui.nightBusy||ui.nightRequiring)return;ui.nightBusy=true;render();try{await (ui.nightSaving||Promise.resolve()).catch(()=>{});const r=await call('generateNight',nConfig(),{replace:index});ui.state=r.state;ui.nightEdit=r.config;if(r.ok){ui.nightMessage=null;}else ui.nightMessage=r.message;}finally{ui.nightBusy=false;render();}}
async function nReset() {
  if (ui.nightBusy || ui.nightResetting || ui.nightApproving) return;
  ui.nightResetting = true; render();
  try {
    await (ui.nightSaving || Promise.resolve()).catch(()=>{});
    ui.state = await call('resetNightDraft');
    ui.nightEdit = JSON.parse(JSON.stringify(ui.state.nightDraft));
    ui.nightEditing = null; ui.nightMessage = null; ui.modal = null;
  } finally { ui.nightResetting = false; render(); }
}
async function nRemoveNight(nid) {
  if(ui.nightRemoving||ui.nightBusy||ui.nightApproving)return;
  ui.nightRemoving=true;render();
  try {
    await (ui.nightSaving||Promise.resolve());
    ui.state=await call('removeNight',nid,true);
    if(ui.nightView===nid)ui.nightView=null;
    if(ui.screen==='night-prep')ui.screen='night';
    if(ui.nightEditing===nid||ui.nightEdit?.editingNightId===nid){
      ui.nightEditing=null;
      if(ui.nightEdit)delete ui.nightEdit.editingNightId;
    }
    ui.modal=null;
  } finally {ui.nightRemoving=false;render();}
}
function nRemoveButton(n){return `<button class="mini" ${ui.nightRemoving||ui.nightBusy||ui.nightApproving||ui.transferBusy?'disabled':''} data-a="${on(()=>{ui.modal={type:'night-remove',nid:n.id};render();})}">Удалить ночь</button>`;}
function nAvailableCopies(key) {
  return Object.values(ui.state.files||{}).filter(entry =>
    entry.filmKey===key && NightPlanner.fileIsAvailable(ui.state,entry) &&
    entry.role!=='exclude' && !ArchiveCatalog.isArchive(ui.state,entry));
}

function nOpenFilmFolder(key) {
  const copies=nAvailableCopies(key);
  if (!copies.length) throw Error('Нет связанной копии на доступном диске.');
  if (copies.length===1) return call('openEntry',copies[0].id);
  ui.modal={type:'night-film-folders',key};
  render();
}

async function nAddToNear(key) {
  if (ui.nightNearAdding || ui.nightBusy || ui.nightApproving || ui.nightResetting || ui.nightRestoring) return;
  if (ui.state.near.some(entry=>entry.ids.includes(key))) return;
  ui.nightNearAdding=true;
  render();
  try {
    await doState('addNear',key);
    say('Фильм добавлен в «Ближайшие».');
  } finally {
    ui.nightNearAdding=false;
    render();
  }
}

function nAddToNearButton(key, nearIds) {
  if (nearIds.has(key)) return '<button class="mini" disabled>Уже в ближайших</button>';
  const disabled=ui.nightNearAdding||ui.nightBusy||ui.nightApproving||ui.nightResetting||ui.nightRestoring;
  return `<button class="mini" ${disabled?'disabled':''} data-a="${on(()=>nAddToNear(key))}">В ближайшие</button>`;
}

function nFilmFolderButton(key) {
  if (!nAvailableCopies(key).length) return '';
  return `<button class="mini" data-a="${on(()=>nOpenFilmFolder(key))}">Показать в папке</button>`;
}

async function nRestoreFilm(key) {
  if (ui.nightBusy||ui.nightResetting||ui.nightApproving||ui.nightRestoring) return;
  const draft=nConfig(), previous=draft.rejectedFilms;
  if (!previous?.includes(key)) return;
  ui.nightRestoring=true;
  draft.rejectedFilms=previous.filter(id=>id!==key);
  render();
  try {
    await nSave();
    ui.nightMessage=null;
  } catch (error) {
    draft.rejectedFilms=previous;
    throw error;
  } finally {
    ui.nightRestoring=false;
    render();
  }
}

function nRestoreButton(key) {
  const disabled=ui.nightBusy||ui.nightResetting||ui.nightApproving||ui.nightRestoring;
  return `<button class="mini" ${disabled?'disabled':''} data-a="${on(()=>nRestoreFilm(key))}">Вернуть в подбор</button>`;
}

function nFilmSummary(film, runtime, description) {
  const director=ui.state.directors[film.dir]?.name;
  const duration=runtime?`${runtime} мин (${nDuration(runtime)})`:'Длительность неизвестна';
  return `<div class="fwrap">${posterHtml(film.poster)}<div>
    <h3>${filmLine(film)}</h3>
    <div class="sub">${esc([director,duration].filter(Boolean).join(' · '))}</div>
    <div class="row">${diskTags(film)}</div>
    <div class="sub">${esc(description)}</div>
  </div></div>`;
}

const nightSequences=[
  ['auto','Оптимальный'],['ascending','От лёгкого к тяжёлому'],
  ['descending','От тяжёлого к лёгкому'],['alternate','Чередование'],['random','Случайный']
];

async function nToggleRequired(key){
  if(ui.nightBusy||ui.nightRequiring||ui.nightResetting||ui.nightRestoring)return;
  const c=nConfig(),previous=c.requiredFilms,keys=new Set(previous||[]);
  if(!keys.delete(key)){
    if(keys.size>=c.count||c.rejectedFilms?.includes(key)||!ui.state.films[key])return;
    keys.add(key);
  }
  ui.nightRequiring=true;
  c.requiredFilms=[...keys];
  try{
    await nSave();
    ui.nightMessage=null;
  }catch(error){
    c.requiredFilms=previous;
    throw error;
  }finally{
    ui.nightRequiring=false;
    render();
  }
}

function nRequiredButton(c,key,addLabel){
  const selected=c.requiredFilms?.includes(key);
  if(!selected&&c.rejectedFilms?.includes(key))return nRestoreButton(key);
  const full=!selected&&c.requiredFilms?.length>=c.count;
  return `<button class="mini ${selected?'on':''}" ${full||ui.nightBusy||ui.nightRequiring?'disabled':''}
    data-a="${on(()=>nToggleRequired(key))}">${selected?'Убрать из обязательных':addLabel}</button>`;
}

function nRequiredPanel(c){
  const keys=c.requiredFilms||[],mode=c.sequence||'auto';
  const hints={
    auto:'Сначала фильмы, которые требуют больше внимания. Учитываются также нагрузка и длительность.',
    ascending:'Сначала лёгкие фильмы, затем более тяжёлые.',
    descending:'Сначала тяжёлые фильмы, затем более лёгкие.',
    alternate:'По возможности лёгкие и тяжёлые фильмы чередуются, начиная с лёгкого.',
    random:'Случайный порядок с учётом условий каждого места.'
  };
  return `<section class="card">
    <div class="row between"><h2>Обязательные фильмы · ${keys.length} из ${c.count}</h2>
      <button class="btn" data-a="${on(()=>{ui.modal={type:'night-required',query:''};render();})}">Добавить фильм</button></div>
    <div class="sub">При сборке программа расставит выбранные фильмы и заполнит остальные места. Закреплённые фильмы останутся на своих местах.</div>
    ${keys.map(key=>{
      const f=ui.state.films[key],index=c.slots.findIndex(s=>s.film===key);
      const position=index<0?'Место подберётся при сборке':(c.slots[index].locked?'Закреплён · место ':'Место ')+(index+1);
      return `<div class="film"><div><h3>${f?filmLine(f):'Фильм отсутствует в библиотеке'}</h3>
        <div class="sub">${position}</div></div>${nRequiredButton(c,key)}</div>`;
    }).join('')}
    ${keys.length>c.count?'<div class="error">Увеличь число мест или убери часть обязательных фильмов.</div>':''}
    <div class="row">${nField('Порядок фильмов','sequence',nightSequences,mode)}
      <div class="sub">${hints[mode]} ${mode==='random'?'':'Без ручной отметки нагрузка и внимание считаются средними только для расстановки.'}</div></div>
  </section>`;
}

function nRequiredPicker(c,m){
  const keys=c.requiredFilms||[];
  const films=Object.values(ui.state.films).filter(f=>nFilmMatches(f,m.query));
  const eligible=new Set();
  for(const slot of c.slots){
    if(slot.locked&&slot.film)eligible.add(slot.film);
    else for(const row of NightPlanner.candidates(ui.state,c,slot))eligible.add(row.key);
  }
  const priority=f=>keys.includes(f.key)?2:Number(eligible.has(f.key)&&!c.rejectedFilms?.includes(f.key));
  films.sort((a,b)=>priority(b)-priority(a));
  return `<div class="row between"><span>Выбрано ${keys.length} из ${c.count}</span>
    <button class="btn primary" data-a="${on(()=>{ui.modal=null;render();})}">Готово</button></div>
    <input class="field wide" id="night-search" aria-label="Фильм, год или режиссёр" placeholder="Фильм, год или режиссёр" value="${esc(m.query||'')}">
    <div class="sub">${keys.length>=c.count?'Все места заняты обязательными фильмами. ':''}Совместимость всей ночи проверим при сборке.</div>
    ${!films.length?'<p>Ничего не найдено.</p>':''}
    ${films.slice(0,100).map(f=>{
      const allowed=eligible.has(f.key),selected=keys.includes(f.key);
      return `<div class="film"><div><h3>${filmLine(f)}</h3>
        <div class="sub">${esc(ui.state.directors[f.dir]?.name||'')} · ${Number(f.runtime)||'?'} мин</div>
        ${!allowed?'<div class="sub warn">Нет подходящего места. Проверь фильтры и закрепления.</div>':''}</div>
        ${allowed||selected?nRequiredButton(c,f.key,'Добавить в ночь'):''}</div>`;
    }).join('')}
    ${films.length>100?'<div class="sub">Показаны первые 100. Уточни поиск.</div>':''}`;
}

function night(){const c=nConfig(),checked=NightPlanner.check(ui.state,c),genres=[['any','Любой'],...Object.entries(NightPlanner.GENRES),['crime-thriller','Криминал + триллер'],['noir','Нуар'],['neonoir','Неонуар']];
  const nearIds=new Set(ui.state.near.flatMap(entry=>entry.ids));
  const countries=[...new Set(Object.values(ui.state.films).flatMap(f=>f.countryCodes?.length?f.countryCodes:f.countries||[]).map(NightPlanner.codeOf).filter(x=>/^[A-Z]{2}$/.test(x)))].sort();
  const countryLabel=x=>{if(x==='SU')return 'СССР';if(x==='CS')return 'Чехословакия';if(x==='YU')return 'Югославия';try{return new Intl.DisplayNames(['ru'],{type:'region'}).of(x);}catch{return x;}};
  return `<div class="head"><div><h1>Собрать ночь${ui.nightEditing?' · изменение плана':''}</h1><div class="sub">Твоя библиотека, ручные отметки и любимые режиссёры. Подбор не меняет очередь.</div></div><button class="btn" data-a="${on(()=>{ui.modal={type:'night-characters',query:''};render();})}">Характеристики фильмов</button><button class="btn" ${ui.nightBusy||ui.nightApproving?'disabled':''} data-a="${on(()=>{ui.modal={type:'night-reset'};render();})}">Сбросить всё</button></div><section class="card"><div class="nsettings">${nField('Источник','source',[['nearfirst','Сначала ближайшие'],['near','Только ближайшие'],['all','Вся библиотека'],['mix','Смесь источников']],c.source)}<label class="nfield">Фильмов (1–20)<input type="number" min="1" max="20" data-night-field="count" value="${c.count}"></label><label class="nfield">Лимит минут, 0 — без лимита<input type="number" min="0" max="10080" data-night-field="limit" value="${c.limit}"><span id="night-hours">${c.limit?nDuration(c.limit):'Без ограничения'}</span></label><label class="nfield">Перерыв, минут<input type="number" min="0" max="180" data-night-field="pause" value="${c.pause}"></label>${nField('Наличие','availability',[['prefer','Предпочитать скачанные'],['only','Только скачанные']],c.availability)}${nField('Режиссёры','mode',[['any','Любые'],['favorites','Только любимые']],c.mode)}</div><div class="row"><label><input type="checkbox" data-night-field="repeat" ${c.repeat?'checked':''}> Повтор режиссёра</label><label><input type="checkbox" data-night-field="rewatch" ${c.rewatch?'checked':''}> Включить «Пересмотреть»</label>${c.source==='mix'?nField('Из ближайших','nearCount',Array.from({length:c.count+1},(_,n)=>[n,`${n} + ${c.count-n} из остальных`]),c.nearCount):''}</div><div class="row"><select id="night-template" class="field"><option value="">Шаблоны условий</option>${(ui.state.nightTemplates||[]).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select><button class="mini" data-a="${on(async()=>{const t=(ui.state.nightTemplates||[]).find(t=>t.id===document.getElementById('night-template').value);if(t){const rejected=[...(nConfig().rejectedFilms||[])];ui.nightEdit=JSON.parse(JSON.stringify(t.config));ui.nightEdit.rejectedFilms=rejected;ui.nightEdit.requiredFilms=[...(c.requiredFilms||[])];ui.nightEditing=null;ui.nightMessage=null;await nSave();render();}})}">Применить</button><button class="mini" data-a="${on(()=>{ui.modal={type:'night-template'};render();})}">Сохранить шаблон</button><button class="mini" data-a="${on(async()=>{await doState('removeNightTemplate',document.getElementById('night-template').value);})}">Удалить шаблон</button></div></section>${nRequiredPanel(c)}${c.rejectedFilms?.length?`<div class="row"><button class="mini" data-a="${on(()=>{ui.modal={type:'night-rejected'};render();})}">Не предлагать в этой ночи · ${c.rejectedFilms.length}</button></div>`:''}${c.slots.some(s=>s.attention!=='any'||s.weight!=='any'||['noir','neonoir'].includes(s.genre))?'<div class="sub">Нагрузка, внимание и нуар используют ваши ручные отметки. Неотмеченные фильмы при этих фильтрах исключаются. «Среднее» внимание допускает и «Без напряжения»; «Готов сосредоточиться» — все известные уровни.</div>':''}${ui.nightMessage?`<div class="error">${esc(ui.nightMessage)}</div>`:''}<div class="grid nslots">${c.slots.map((s,i)=>{
    const f=ui.state.films[s.film],analysis=NightPlanner.analyzeCandidates(ui.state,c,s),row=f&&analysis.rows.find(r=>r.key===f.key);
    const cs=countries.filter(code=>s.region==='any'||NightPlanner.REGIONS[s.region].includes(code));
    return `<section class="card"><div class="row between"><h2>Место ${i+1}</h2><div class="row"><button class="mini ${s.locked?'on':''}" ${!f?'disabled':''} data-a="${on(async()=>{s.locked=!s.locked;await nSave();render();})}">${s.locked?'◆ Закреплён':'◇ Закрепить'}</button><button class="mini" title="Переместить всё место на одну позицию выше: фильм, условия и закрепление" aria-label="Переместить место ${i+1} выше" ${i===0?'disabled':''} data-a="${on(async()=>{[c.slots[i-1],c.slots[i]]=[c.slots[i],c.slots[i-1]];await nSave();render();})}">↑</button></div></div><div class="nfilters">${nField('Источник','source',[['inherit','Как для ночи'],['near','Ближайшие'],['rest','Остальная библиотека'],['rewatch','Пересмотреть']],s.source,i)}${nField('Жанр','genre',genres,s.genre,i)}${nField('Кинематограф','region',[['any','Любой'],['asia','Азиатское кино'],['europe','Европейское кино'],['america','Американское кино']],s.region,i)}${nField('Уточнить страну','country',[['any','Любая'],...cs.map(x=>[x,countryLabel(x)])],s.country,i)}${nField('Эмоциональная нагрузка','weight',[['any','Неважно'],['light','Лёгкий'],['medium','Средний'],['heavy','Тяжёлый']],s.weight,i)}${nField('Внимание сегодня','attention',[['any','Неважно'],['easy','Не хочу вникать'],['medium','Среднее'],['focused','Готов сосредоточиться']],s.attention,i)}${nField('Режиссёр','director',[['any','Любой'],...Object.values(ui.state.directors).sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(d=>[d.id,(d.fav?'★ ':'')+d.name])],s.director,i)}</div>${nDiagnostics(i,analysis)}${f?nFilmSummary(f,row?.runtime||f.runtime,row?row.reasons.join(' · '):'Не соответствует условиям: '+NightPlanner.explainFilm(ui.state,c,s,f.key).join('; ')+'.'):'<div class="sub">Выбери фильм вручную или подбери ночь.</div>'}<div class="row"><button class="mini" data-a="${on(()=>{ui.modal={type:'night-choose',index:i,query:''};render();})}">Выбрать фильм</button><button class="mini" ${s.locked||!f||c.requiredFilms?.includes(s.film)||ui.nightBusy?'disabled':''} data-a="${on(()=>nGenerate(i))}">Другой вариант</button>${f?`${nRequiredButton(c,f.key,"Оставить в ночи")}<button class="mini" data-a="${on(()=>{ui.modal={type:'night-tags',key:f.key};render();})}">Мои отметки</button>${nFilmFolderButton(f.key)}${nAddToNearButton(f.key,nearIds)}`:''}</div>${s.director!=='any'?`<button class="mini" data-a="${on(async()=>{await call('filmography',s.director);await refresh();c.allowFilmography=true;await nSave();ui.modal={type:'night-choose',index:i,query:''};render();})}">Предложить и другие фильмы режиссёра</button>`:''}</section>`;}).join('')}</div><section class="card nsummary"><div class="row between"><div><h2>${nDuration(checked.total)}${checked.unknownRuntime?' + неизвестная длительность':''}</h2><div class="sub">С перерывами · ${c.limit?`лимит ${nDuration(c.limit)}`:'без лимита'}</div>${checked.errors.length?`<div class="sub warn">${esc(checked.errors[0])}</div>`:''}</div><div class="row"><button class="btn" ${ui.nightBusy?'disabled':''} data-a="${on(()=>nGenerate())}">${ui.nightBusy?'Подбираю…':'Подобрать / пересобрать свободные'}</button><button class="btn primary" ${checked.errors.length||ui.nightBusy?'disabled':''} data-a="${on(()=>{ui.modal={type:'night-approve'};render();})}">Утвердить ночь</button></div></div></section>${ui.nightEditing?`<button class="btn" data-a="${on(async()=>{ui.nightEditing=null;delete ui.nightEdit.editingNightId;await nSave();render();})}">Отменить режим изменения (создать новую ночь)</button>`:''}${nightHistory()}`;
}
function nightHistory(){return (ui.state.nights||[]).length?`<section class="card"><h2>Сохранённые ночи</h2>${[...ui.state.nights].reverse().map(n=>`<div class="row between"><span>${esc(n.date)} · ${n.slots.length} фильма · ${nDuration(n.total)} · разобрано ${n.slots.filter(s=>s.result).length}/${n.slots.length}</span><button class="mini" data-a="${on(()=>{ui.nightView=n.id;ui.screen='night-prep';render();})}">Подготовка</button>${!n.slots.some(s=>s.result)?`<button class="mini" data-a="${on(()=>{ui.nightEdit=JSON.parse(JSON.stringify(n.config));ui.nightEdit.editingNightId=n.id;ui.nightEditing=n.id;nSave().catch(()=>{});ui.screen='night';render();})}">Изменить план</button>`:''}<button class="mini" data-a="${on(()=>{ui.screen='morning';render();})}">Утренний разбор</button>${nRemoveButton(n)}</div>`).join('')}</section>`:'';}
function nTaskRows(n,s,i){const f=ui.state.films[s.key],files=Object.values(ui.state.files||{}).filter(e=>e.filmKey===s.key&&e.state==='linked');const healthy=files.filter(e=>NightPlanner.fileIsAvailable(ui.state,e));const uncertain=files.some(e=>!NightPlanner.fileIsAvailable(ui.state,e))||!!Object.keys(ui.state.lost||{}).length|| (ui.state.scan?.offline||[]).length;
 const tasks=[{key:'file',text:healthy.some(e=>e.role==='today')?'Файл уже в «Сегодня»':healthy.length?'Перенести файл в «Сегодня»':uncertain?'Наличие неизвестно — проверь доступность источников':ui.state.allConnected?'Файл не найден: скачать и положить в «Сегодня»':'На подключённых дисках нет: проверить остальные или скачать',done:healthy.some(e=>e.role==='today')},{key:'subs',text:files.some(e=>e.subs?.state==='ru')?'Русские субтитры найдены':files.some(e=>e.subs?.state==='other')?'При необходимости подготовить перевод субтитров':'Проверить субтитры: надёжных сведений нет',done:files.some(e=>e.subs?.state==='ru')}];if(files.length>1)tasks.push({key:'copies',text:'Проверить несколько копий и размеры',done:!!f?.dupOk});
 return `<div class="col2">${tasks.map(t=>`<label><input type="checkbox" data-night-task="${i}:${t.key}" data-nid="${n.id}" ${(n.tasks[`${i}:${t.key}`]??t.done)?'checked':''}> ${esc(t.text)}</label>`).join('')}${files.map(e=>`<div class="row"><span class="path">${esc(e.path)} · ${gb(e.size)}</span>${healthy.includes(e)&&e.role!=='today'?`<button class="mini" ${ui.transferBusy||ui.transferPreviewBusy?'disabled':''} data-a="${on(()=>previewTransfer(n.id,i,e.id))}">Предпросмотр переноса</button>`:''}<button class="mini" data-a="${on(()=>call('openEntry',e.id))}">Открыть папку</button></div>`).join('')}</div>`;
}
function nightPrep(){const n=(ui.state.nights||[]).find(n=>n.id===(ui.nightView||ui.state.activeNight));if(!n)return '<div class="card">Утверди ночь, чтобы открыть подготовку.</div>';return `<div class="head"><div><h1>Подготовка ночи · ${esc(n.date)}</h1><div class="sub">${nDuration(n.total)} с перерывами. Перенос запускается по подтверждённому предпросмотру; отметки подготовки не означают просмотр.</div></div><button class="btn" data-a="${on(()=>{ui.screen='night';render();})}">Вернуться к подбору</button><button class="btn primary" data-a="${on(()=>{ui.screen='morning';render();})}">Утренний разбор</button>${nRemoveButton(n)}</div>${n.mergeReviewRequired?'<div class="notice">В этом плане были обе объединённые записи. Проверь состав перед использованием; при необходимости пересобери план.</div>':''}${transferPanel(n.id)}${n.slots.map((s,i)=>`<section class="card"><h2>${i+1}. ${esc(s.title)} (${s.year||'—'})</h2><div class="sub">${s.runtime?s.runtime+' мин · '+nDuration(s.runtime):'Длительность неизвестна'}</div>${nTaskRows(n,s,i)}</section>`).join('')}`;}
function nightMorning(){return [...(ui.state.nights||[])].reverse().map(n=>`<section class="card">${n.slots.every(s=>s.result)?`<details><summary>Разобранная ночь · ${esc(n.date)}</summary>`:`<h2>Утверждённая ночь · ${esc(n.date)}</h2>`}${n.slots.map((s,i)=>`<div class="card"><h3>${i+1}. ${esc(s.title)} (${s.year||'—'})</h3>${s.mergePlanConflict?'<div class="sub">В плане были обе объединённые записи. Пересобери план перед просмотром.</div>':''}${s.mergedFilm?'<div class="sub">История сохранена при объединении. Старые результаты и их оценки больше не изменяются.</div>':''}<div class="row">${[['watched','Посмотрел'],['dropped','Бросил'],['skipped','Не посмотрел']].map(([v,l])=>`<button class="mini ${s.result===v?'on':''}" ${s.mergedFilm||s.mergePlanConflict?'disabled':''} data-a="${on(()=>doState('setNightResult',n.id,i,v))}">${l}</button>`).join('')}${s.result?`<button class="mini" ${s.mergedFilm||s.mergePlanConflict?'disabled':''} data-a="${on(()=>doState('setNightResult',n.id,i,null))}">Отменить отметку</button>`:''}</div>${s.result==='skipped'?'<div class="sub">Не просмотрен в эту ночь. Очередь и ближайшие сохранены; новой задачи переноса нет.</div>':['watched','dropped'].includes(s.result)?`<div class="row"><span class="sub">Оценка</span><select data-night-rating="${i}" data-nid="${n.id}" ${s.mergedFilm||s.mergePlanConflict?'disabled':''}>${nOptions([['','Без оценки'],...Array.from({length:10},(_,i)=>[i+1,i+1])],s.rating||'')}</select></div>`:'<div class="sub">Ожидает разбора.</div>'}</div>`).join('')}${n.slots.every(s=>s.result)?'</details>':''}</section>`).join('');}
function nSearchText(value){return String(value??'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
function nFilmMatches(f,query){
  const words=nSearchText(query).split(' ').filter(Boolean);
  const text=nSearchText([titleOf(f),f.tmdbTitle,f.originalTitle,...(f.altTitles||[]),f.year,...directorNames(ui.state.directors[f.dir]||{})].join(' '));
  return words.every(word=>text.includes(word));
}
function nChoiceReasons(index,key){
  const c=nConfig();
  return [...((c.rejectedFilms||[]).includes(key)?['Уже отклонён для этой ночи']:[]),...NightPlanner.explainFilm(ui.state,c,c.slots[index],key)];
}
async function nChooseFilm(index,key){
  if(!nSelect(null,index).some(f=>f.key===key))throw Error('Фильм не подходит: '+nChoiceReasons(index,key).join('; '));
  const c=nConfig();c.slots[index].film=key;c.slots[index].locked=true;ui.nightMessage=null;
  await nSave();ui.modal=null;render();
}
function nightModal(){if(ui.modal.type==='night-transfer')return transferModal();const m=ui.modal,c=nConfig();let title='',body='';
 if(m.type==='night-rejected'){
   title='Не предлагать в этой ночи';
   const near=new Set((ui.state.near||[]).flatMap(entry=>entry.ids));
   body=(c.rejectedFilms||[]).map(key=>{
     const film=ui.state.films[key];
     if(!film)return `<div class="film"><div class="ftitle">Фильм больше не найден в библиотеке</div>${nRestoreButton(key)}</div>`;
     const copies=ui.files?.get(key)||[];
     const healthy=copies.filter(entry=>NightPlanner.fileIsAvailable(ui.state,entry));
     const runtime=NightPlanner.filmRuntime(film,healthy);
     const reasons=NightPlanner.filmReasons(ui.state,film,near.has(key),copies,healthy);
     return `<div class="film">${nFilmSummary(film,runtime,reasons.join(' · '))}${nRestoreButton(key)}</div>`;
   }).join('')||'<p class="sub">Для этой ночи пока нет отклонённых фильмов.</p>';
 }
 if(m.type==='night-film-folders'){
   title='Показать в папке';
   body=nAvailableCopies(m.key).map(entry=>`<div class="film"><div><div class="path">${esc(entry.path)}</div><div class="sub">${entry.role==='today'?'В «Сегодня»':'Обычный диск'}</div></div><button class="mini" data-a="${on(()=>call('openEntry',entry.id))}">Показать эту копию</button></div>`).join('')||'<p class="sub">Нет связанной копии на доступном диске.</p>';
 }
 if(m.type==='night-required'){title='Обязательные фильмы';body=nRequiredPicker(c,m);}
 if(m.type==='night-choose'||m.type==='night-characters'){
   const isChoice=m.type==='night-choose',searching=!!nSearchText(m.query);
   title=isChoice?'Выбрать фильм для места '+(m.index+1):Number.isInteger(m.index)?'Отметки для места '+(m.index+1):'Ручные характеристики фильмов';
   const nearIds=isChoice?new Set(ui.state.near.flatMap(entry=>entry.ids)):null;
   const allowed=isChoice?new Map(nSelect(null,m.index).map(r=>[r.key,r])):null;
   const markingSlot=!isChoice&&Number.isInteger(m.index)?{...c.slots[m.index],attention:'any',weight:'any',genre:['noir','neonoir'].includes(c.slots[m.index].genre)?'any':c.slots[m.index].genre}:null;
   const marking=markingSlot?new Set(NightPlanner.candidates(ui.state,{...c,limit:0},markingSlot).map(r=>r.key)):null;
   const films=Object.values(ui.state.films).filter(f=>(!allowed||searching||allowed.has(f.key))&&(!marking||marking.has(f.key))&&nFilmMatches(f,m.query));
   if(isChoice)films.sort((a,b)=>Number(allowed.has(b.key))-Number(allowed.has(a.key)));
   const count=isChoice&&searching?`Найдено в библиотеке: ${films.length}. Подходят для этого места: ${films.filter(f=>allowed.has(f.key)).length}.`:`${films.length} вариантов.`;
   body=`<input class="field wide" id="night-search" aria-label="Фильм, год или режиссёр" placeholder="Фильм, год или режиссёр" value="${esc(m.query||'')}"><div class="sub">${count}</div>${isChoice&&searching?'<div class="sub">Поиск по всей библиотеке. Для неподходящих фильмов указана причина; условия места сохраняются.</div>':''}${marking?'<div class="sub">Для расстановки отметок показаны фильмы без фильтров ручных характеристик и длительности. Условия подбора не меняются.</div>':''}${isChoice&&!searching&&!allowed.size?nDiagnostics(m.index):''}${!films.length&&searching?'<p class="sub">По этому запросу ничего не найдено. Попробуй часть названия, оригинальное название или режиссёра.</p>':''}${films.slice(0,100).map(f=>{
     const row=allowed?.get(f.key);
     return `<div class="film"><div><h3>${filmLine(f)}</h3><div class="sub">${esc((ui.state.directors[f.dir]||{}).name||'')} · ${f.runtime||'?'} мин</div>${isChoice?`<div class="sub">${esc(row?row.reasons.join(' · '):'Не подходит для этого места: '+nChoiceReasons(m.index,f.key).join('; '))}</div>`:''}</div><button class="mini" data-a="${on(()=>{ui.modal={type:'night-tags',key:f.key,back:{...m}};render();})}">Мои отметки</button>${isChoice?`<button class="mini on" ${!row||ui.nightRestoring?'disabled':''} data-a="${on(()=>nChooseFilm(m.index,f.key))}">Выбрать</button>${nAddToNearButton(f.key,nearIds)}${c.rejectedFilms?.includes(f.key)?nRestoreButton(f.key):''}`:''}</div>`;
   }).join('')}${films.length>100?'<div class="sub">Показаны первые 100. Уточни поиск.</div>':''}`;
 }
 if(m.type==='night-tags'){const f=ui.state.films[m.key],t=f.nightTags||{};title='Характеристики фильма · '+titleOf(f);body=`<div class="sub">Характеристики задаёшь ты. «Не определено» не означает лёгкий фильм.</div><div class="nfilters"><label class="nfield">Эмоциональная нагрузка<select id="nt-weight">${nOptions([['unknown','Не определено'],['light','Лёгкий'],['medium','Средний'],['heavy','Тяжёлый']],t.weight||'unknown')}</select></label><label class="nfield">Требуемое внимание<select id="nt-attention">${nOptions([['unknown','Не определено'],['easy','Без напряжения'],['medium','Среднее'],['focused','Требует внимания']],t.attention||'unknown')}</select></label><label class="nfield">Длительность вручную (0 — использовать файл/TMDB)<input type="number" id="nt-runtime" min="0" max="10080" value="${t.runtime||0}"></label></div><div class="row"><label><input id="nt-noir" type="checkbox" ${t.styles?.includes('noir')?'checked':''}> Нуар</label><label><input id="nt-neonoir" type="checkbox" ${t.styles?.includes('neonoir')?'checked':''}> Неонуар</label><button class="mini" data-a="${on(async()=>{await doState('toggleFav',f.dir);})}">${ui.state.directors[f.dir]?.fav?'★ Любимый режиссёр':'☆ Отметить режиссёра любимым'}</button></div><button class="btn primary" data-a="${on(async()=>{await doState('setNightTags',m.key,{weight:document.getElementById('nt-weight').value,attention:document.getElementById('nt-attention').value,runtime:Number(document.getElementById('nt-runtime').value)||null,styles:['noir','neonoir'].filter(x=>document.getElementById('nt-'+x).checked)});ui.nightMessage=null;ui.modal=m.back||null;render();})}">Сохранить</button>`;}
 if(m.type==='night-approve'){title=ui.nightEditing?'Сохранить изменения утверждённой ночи':'Утвердить ночь';const d=new Date();const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');body=`<div class="sub">План сохранится отдельно. Подбор не добавляет просмотр и не меняет очередь. Ранее утверждённые ночи останутся в истории.</div><label class="nfield">Дата начала ночи<input type="date" id="night-date" value="${ui.nightEditing?(ui.state.nights.find(n=>n.id===ui.nightEditing)?.date||date):date}" ${ui.nightEditing?'disabled':''}></label><button class="btn primary" data-a="${on(async()=>{if(ui.nightApproving)return;const date=document.getElementById('night-date').value;ui.nightApproving=true;try{const r=ui.nightEditing?await call('reviseNight',ui.nightEditing,c):await call('approveNight',c,date);ui.nightEditing=null;ui.nightEdit=JSON.parse(JSON.stringify(r.state.nightDraft));ui.state=r.state;ui.nightView=r.nightId;ui.modal=null;ui.screen='night-prep';render();}finally{ui.nightApproving=false;}})}">Утвердить и открыть подготовку</button>`;}
 if(m.type==='night-remove'){const n=(ui.state.nights||[]).find(n=>n.id===m.nid);title='Удалить сохранённую ночь?';body=n?`<p>Ночь ${esc(n.date)} · ${n.slots.length} фильма</p><ul>${n.slots.map(s=>`<li>${esc(s.title)} (${esc(s.year||'—')})</li>`).join('')}</ul><p>Удалятся план ночи, его задачи подготовки и разбор по местам. Просмотры и оценки фильмов, очередь, ближайшие и все файлы сохранятся.</p><p class="sub">Восстановить этот план и отменить его результаты через разбор ночи после удаления нельзя.</p><div class="row"><button class="btn" ${ui.nightRemoving?'disabled':''} data-a="${on(()=>{ui.modal=null;render();})}">Отмена</button><button class="btn primary" ${ui.nightRemoving?'disabled':''} data-a="${on(()=>nRemoveNight(n.id))}">${ui.nightRemoving?'Удаляю…':'Да, удалить ночь'}</button></div>`:'<p>Ночь уже удалена.</p>';}
 if(m.type==='night-reset'){title='Сбросить подбор ночи?';body=`<div class="sub">Очистятся выбранные фильмы, список обязательных, закрепления, условия всех мест и список отклонённых для этой ночи фильмов. Общие настройки вернутся к исходным: 4 фильма, 480 минут, перерывы 10 минут.</div><div class="sub">Утверждённые ночи, результаты просмотров, шаблоны, очередь и характеристики фильмов сохранятся. Изменение утверждённой ночи будет отменено без изменения её плана.</div><button class="btn primary" ${ui.nightResetting?'disabled':''} data-a="${on(nReset)}">${ui.nightResetting?'Сбрасываю…':'Да, сбросить всё'}</button>`;}
 if(m.type==='night-template'){title='Сохранить шаблон условий';body=`<input class="field wide" id="night-template-name" maxlength="80" placeholder="Название шаблона"><button class="btn primary" data-a="${on(async()=>{await doState('saveNightTemplate',document.getElementById('night-template-name').value,c);ui.modal=null;render();})}">Сохранить</button>`;}
 return `<div class="shade"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="row between"><h2>${esc(title)}</h2><button class="mini" ${ui.nightRestoring?'disabled':''} data-a="${on(()=>{if(!ui.nightRestoring){ui.modal=null;render();}})}">Закрыть</button></div>${body}</div></div>`;
}
document.addEventListener('change',async e=>{try{const el=e.target;if(el.dataset.nid){if(el.dataset.nightTask!==undefined)await doState('setNightTask',el.dataset.nid,el.dataset.nightTask,el.checked);if(el.dataset.nightRating!==undefined)await doState('rateNight',el.dataset.nid,Number(el.dataset.nightRating),el.value?Number(el.value):null);return;}const key=el.dataset.nightField;if(!key||ui.nightResetting)return;const c=nConfig();if(el.type==='number'&&(!Number.isFinite(el.valueAsNumber)||!el.checkValidity())){render();return;}const value=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):key==='nearCount'?Number(el.value):el.value;if(el.dataset.nightIndex!==undefined){const s=c.slots[Number(el.dataset.nightIndex)];s[key]=value;if(key==='region')s.country='any';}else{c[key]=value;if(key==='count'){c.slots=Array.from({length:c.count},(_,i)=>c.slots[i]||NightPlanner.slot());c.nearCount=Math.min(c.nearCount,c.count);}}ui.nightMessage=null;await nSave();render();}catch{/* call displays errors */}});
document.addEventListener('input',e=>{if(e.target.id==='night-search'){const pos=e.target.selectionStart;ui.modal.query=e.target.value;render();const el=document.getElementById('night-search');el.focus();el.setSelectionRange(pos,pos);}if(e.target.dataset.nightField==='limit'){const n=e.target.valueAsNumber;const el=document.getElementById('night-hours');if(el)el.textContent=Number.isFinite(n)&&n>=0?n?nDuration(n):'Без ограничения':'Проверь число минут';}});
