'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const P=require('../src/planner'),{Service}=require('../src/service');
function state(){return {films:Object.fromEntries(Array.from({length:8},(_,i)=>[`m${i+1}`,{key:`m${i+1}`,tmdbId:i+1,userTitle:`Фильм ${i+1}`,year:2000+i,dir:i+1,directorIds:[i+1],status:i<4?'queue':'disk',runtime:90,countries:i%2?['Франция']:['Япония'],genres:['Криминал','Триллер'],nightTags:{weight:i%2?'heavy':'light',attention:'easy',styles:['noir']},watched:[],rating:null,pending:false}])),directors:Object.fromEntries(Array.from({length:8},(_,i)=>[i+1,{id:i+1,name:`Режиссёр ${i+1}`,fav:i<3}])),near:[{key:'n1',ids:['m1']},{key:'n2',ids:['m2']},{key:'n3',ids:['m3']}],files:{a:{id:'a',path:'/films/a.mkv',filmKey:'m5',state:'linked',duration:88,role:'today',size:10}},folders:[],settings:{},nearRemoved:[]};}
function svc(){const s=new Service({dir:fs.mkdtempSync(path.join(os.tmpdir(),'mn-night-'))});s.state={...s.state,...state()};return s;}
const config=(n=4)=>({...P.defaults(),count:n,nearCount:Math.min(2,n),slots:Array.from({length:n},P.slot)});
test('подбор соблюдает время, квоты, закрепление, регион и жанр',()=>{const s=state(),c=config();c.source='mix';c.nearCount=2;c.limit=390;c.slots[0].film='m1';c.slots[0].locked=true;c.slots[0].region='asia';c.slots[1].country='FR';c.slots[1].genre='crime-thriller';const result=P.generate(s,c);assert.equal(result.ok,true);assert.equal(result.config.slots[0].film,'m1');assert.equal(result.rows.filter(r=>r.near).length,2);assert.ok(result.total<=390);assert.equal(new Set(result.rows.map(r=>r.key)).size,4);});
test('скачанный запас предпочтительнее нескaчанной очереди; локальная длительность учитывается',()=>{const s=state(),c=config(1);c.source='all';const r=P.generate(s,c);assert.equal(r.rows[0].key,'m5');assert.equal(r.rows[0].runtime,88);s.folders=[{path:'/films',status:'offline'}];c.availability='only';assert.equal(P.generate(s,c).ok,false);});
test('неизвестные характеристики и длительность не удовлетворяют строгим условиям',()=>{const s=state(),c=config(1);for(const f of Object.values(s.films)){f.runtime=null;delete f.nightTags;}s.files={};assert.equal(P.generate(s,c).ok,false);c.limit=0;assert.equal(P.generate(s,c).ok,true);c.slots[0].weight='light';assert.equal(P.generate(s,c).ok,false);});
test('альтернативы или и совместный режиссёр не занимают два места',()=>{const s=state(),c=config(2);c.source='near';s.near=[{key:'or',ids:['m1','m2']}];assert.equal(P.generate(s,c).ok,false);s.near=[{key:'a',ids:['m1']},{key:'b',ids:['m2']}];s.films.m2.directorIds=[1,2];assert.equal(P.generate(s,c).ok,false);c.repeat=true;assert.equal(P.generate(s,c).ok,true);});
test('замена сохраняет остальные фильмы и не нарушает закрепление',()=>{const s=state(),c=P.generate(s,config()).config;const old=c.slots.map(s=>s.film);const r=P.generate(s,c,{replace:1,seed:7});assert.equal(r.ok,true);assert.notEqual(r.config.slots[1].film,old[1]);old.forEach((k,i)=>{if(i!==1)assert.equal(r.config.slots[i].film,k);});c.slots[1].locked=true;assert.throws(()=>P.generate(s,c,{replace:1}),/открепи/);});
test('пересмотр и фильмография включаются явно; любимые только по ручной метке',()=>{const s=state(),c=config(1);s.films.m1.status='watched';s.films.m1.rewatch=true;c.slots[0].director='1';assert.equal(P.generate(s,c).ok,false);c.rewatch=true;assert.equal(P.generate(s,c).ok,true);s.films.m1.status='candidate';c.rewatch=false;assert.equal(P.generate(s,c).ok,false);c.allowFilmography=true;assert.equal(P.generate(s,c).ok,true);c.mode='favorites';s.directors[1].fav=false;s.films.m1.rating=10;assert.equal(P.generate(s,c).ok,false);});
test('Польша и скандинавские страны входят в европейское кино по старым и новым данным',()=>{for(const name of ['Польша','Норвегия','Швеция','Финляндия','Исландия','Denmark']){const s=state(),c=config(1);c.slots[0].director='1';c.slots[0].region='europe';s.films.m1.countries=[name];assert.equal(P.generate(s,c).ok,true,name);}});
test('утверждение и шаблон не меняют библиотеку; черновик и история переживают перезапуск',()=>{const s=svc(),c=P.generate(s.state,config()).config,before=JSON.stringify(s.state.films);s.saveNightDraft(c);s.saveNightTemplate('Шаблон',c);s.approveNight(c,'2026-11-04');assert.equal(JSON.stringify(s.state.films),before);const restored=new Service({dir:s.dir});assert.equal(restored.state.nights.length,1);assert.equal(restored.state.nightDraft.slots.length,4);assert.equal(restored.state.nightTemplates[0].config.slots.every(s=>!s.film&&!s.locked),true);});
test('не посмотрел сохраняет очередь и ближайшие, просмотр можно отменить без дублей истории',()=>{const s=svc(),c=config(1);c.slots[0].film='m1';const {nightId}=s.approveNight(c,'2026-11-04');const before=JSON.stringify(s.state.films.m1),near=JSON.stringify(s.state.near);s.setNightResult(nightId,0,'skipped');assert.equal(JSON.stringify(s.state.films.m1),before);assert.equal(JSON.stringify(s.state.near),near);assert.throws(()=>s.rateNight(nightId,0,8),/Сначала/);s.setNightResult(nightId,0,'watched');s.setNightResult(nightId,0,'watched');assert.equal(s.state.films.m1.watched.length,1);s.rateNight(nightId,0,8);s.setNightResult(nightId,0,null);assert.equal(s.state.films.m1.watched.length,0);assert.equal(s.state.films.m1.status,'queue');assert.equal(s.state.films.m1.rating,null);assert.equal(JSON.stringify(s.state.near),near);});
test('пропуск пересмотра не закрывает прежнюю задачу переноса',()=>{const s=svc(),c=config(1);s.state.films.m5.status='watched';s.state.films.m5.rewatch=true;c.rewatch=true;c.slots[0].film='m5';s.refreshTasks();const {nightId}=s.approveNight(c,'2026-11-04');s.setNightResult(nightId,0,'skipped');assert.equal(s.state.films.m5.moveTask,true);});
test('изменение старой ночи не отменяет более поздний просмотр; неверная дата отклоняется',()=>{const s=svc(),c=config(1);c.slots[0].film='m1';assert.throws(()=>s.approveNight(c,'2026-02-31'),/дату/);const first=s.approveNight(c,'2026-11-04').nightId;s.setNightResult(first,0,'watched');c.rewatch=true;s.state.films.m1.rewatch=true;const second=s.approveNight(c,'2026-11-05').nightId;s.setNightResult(second,0,'watched');assert.throws(()=>s.setNightResult(first,0,null),/поздний/);});
test('выбор имени keep/custom сохраняется; расширение отдельно и дополнительного года нет',async()=>{const s=svc(),r=s.dir,file=path.join(r,'Старое.mkv');fs.writeFileSync(file,'video');s.state.files={x:{id:'x',path:file,name:'Старое.mkv',title:'Старое',filmKey:'m1',state:'linked',kind:'file'}};s.setRenamePreference('x','keep');assert.equal(s.renamePlan().length,0);assert.equal(new Service({dir:r}).state.files.x.renamePreference,'keep');s.setRenamePreference('x','custom','Личное имя (2020).mkv');const p=s.renamePlan()[0];assert.equal(p.to,'Личное имя (2020).mkv');assert.equal(p.requiresConfirmation,true);await s.applyRename(['x'],['x']);assert.ok(fs.existsSync(path.join(r,p.to)));assert.equal(s.renamePlan().length,0);assert.throws(()=>s.setRenamePreference(p.dir+'/missing','custom','x'),/не найден/);const id=Object.keys(s.state.files)[0];for(const bad of ['../escape','CON','..','bad:name'])assert.throws(()=>s.setRenamePreference(id,'custom',bad));});

test('соседняя папка с похожим именем не становится недоступной',()=>{const s=state(),c=config(1);s.folders=[{path:'/films2',status:'offline'}];c.availability='only';assert.equal(P.generate(s,c).ok,true);});
test('отмена результата после снятия оценки восстанавливает прежнюю оценку',()=>{const s=svc(),c=config(1);s.state.films.m1.rating=9;c.slots[0].film='m1';const n=s.approveNight(c,'2026-11-04').nightId;s.setNightResult(n,0,'watched');s.rateNight(n,0,null);s.setNightResult(n,0,null);assert.equal(s.state.films.m1.rating,9);});
test('не возвращается строка или, если другой её фильм уже просмотрен',()=>{const s=svc(),c=config(1);s.state.near=[{key:'or',ids:['m1','m2']}];c.slots[0].film='m1';const n=s.approveNight(c,'2026-11-04').nightId;s.setNightResult(n,0,'watched');s.state.films.m2.status='watched';s.setNightResult(n,0,null);assert.equal(s.state.near.length,0);});
test('отказ от переименования переживает изменение размера файла и повторный обход',async()=>{const s=svc(),r=s.dir;const file=path.join(r,'Фильм 1 (2001).mkv');const {MIN_FILM_BYTES}=require('../src/scanner');const fd=fs.openSync(file,'w');fs.ftruncateSync(fd,MIN_FILM_BYTES+1);fs.closeSync(fd);s.state.files={};s.addFolder(r);await s.scanAll();const id=Object.keys(s.state.files)[0];s.chooseEntryFilm(id,'m1');s.setRenamePreference(id,'keep');fs.truncateSync(file,MIN_FILM_BYTES+10);await s.scanAll();assert.equal(s.state.files[id].renamePreference,'keep');assert.equal(s.renamePlan().length,0);});
test('ограниченный поиск сообщает об отсутствии результата без ослабления фильтров',()=>{const s=state(),c=config();const r=P.generate(s,c,{maxNodes:0});assert.equal(r.ok,false);assert.match(r.message,/отведённое время/);assert.deepEqual(r.config,c);});
test('страны старой библиотеки распознаются и вне первых регионов',()=>{assert.equal(P.codeOf('Кот-д’Ивуар'),'CI');assert.equal(P.codeOf('Аргентина'),'AR');assert.equal(P.codeOf('France'),'FR');assert.equal(P.codeOf('Новая Зеландия'),'NZ');});

test('изменение утверждённого плана сохраняет идентичность, но не допускается после разбора',()=>{const s=svc(),c=P.generate(s.state,config()).config;const id=s.approveNight(c,'2026-11-04').nightId;const changed=P.generate(s.state,c,{replace:0}).config;s.reviseNight(id,changed);assert.equal(s.state.nights.length,1);assert.equal(s.state.nights[0].revisions.length,1);assert.equal(s.state.nights[0].slots[0].key,changed.slots[0].film);s.setNightResult(id,0,'skipped');assert.throws(()=>s.reviseNight(id,c),/разбиралась/);});

test('сброс всего подбора сохраняет библиотеку, шаблоны, историю и утверждённую ночь',()=>{
  const s=svc(),c=P.generate(s.state,config()).config;
  const nid=s.approveNight(c,'2026-11-04').nightId;s.saveNightTemplate('Мой шаблон',c);s.setNightResult(nid,0,'skipped');
  c.limit=900;c.slots[0].locked=true;c.editingNightId=nid;s.saveNightDraft(c);
  const before=JSON.parse(JSON.stringify(s.state));s.resetNightDraft();
  assert.deepEqual(s.state.nightDraft,P.defaults());
  for(const key of Object.keys(before).filter(k=>k!=='nightDraft'))assert.deepEqual(s.state[key],before[key],key);
  const restored=new Service({dir:s.dir});assert.deepEqual(restored.state.nightDraft,P.defaults());assert.equal(restored.state.nights[0].slots[0].result,'skipped');assert.equal(restored.state.activeNight,nid);
});

test('внимание сегодня — верхний предел: среднее допускает easy/medium, неизвестное не считается лёгким',()=>{
  const s=state(),c=config(1);Object.values(s.films).forEach(f=>f.status='nointerest');s.films.m1.status='queue';
  c.slots[0].attention='medium';for(const level of ['easy','medium']){s.films.m1.nightTags.attention=level;assert.equal(P.generate(s,c).ok,true,level);}
  for(const level of ['focused','unknown',undefined]){s.films.m1.nightTags.attention=level;assert.equal(P.generate(s,c).ok,false,String(level));}
  c.slots[0].attention='focused';for(const level of ['easy','medium','focused']){s.films.m1.nightTags.attention=level;assert.equal(P.generate(s,c).ok,true,level);}
  c.slots[0].attention='easy';s.films.m1.nightTags.attention='medium';assert.equal(P.generate(s,c).ok,false);
});

test('сценарий скриншота: отказ на первом/азиатском месте объясняется отсутствием ручной отметки',()=>{
  const s=state(),c=config();for(const f of Object.values(s.films))delete f.nightTags;
  c.slots[0].attention='medium';c.slots[1].attention='medium';c.slots[1].region='asia';
  const before=JSON.stringify({s,c});let r=P.generate(s,c);assert.equal(r.ok,false);assert.equal(r.issue.index,0);assert.match(r.message,/Не задана ваша отметка внимания/);assert.equal(r.issue.diagnosis.excluded.attentionUnknown,8);assert.equal(JSON.stringify({s,c}),before);
  c.slots[0].attention='any';r=P.generate(s,c);assert.equal(r.issue.index,1);assert.equal(r.issue.diagnosis.fixable.attention,4);
  s.films.m1.nightTags={attention:'easy'};r=P.generate(s,c);assert.equal(r.ok,true);assert.equal(r.config.slots[1].film,'m1');assert.equal(s.films.m3.nightTags,undefined);
});

test('диагностика разделяет страну, ручные отметки, длительность и недоступные файлы',()=>{
  const s=state(),c=config(1);c.availability='only';c.slots[0].region='asia';c.slots[0].attention='medium';
  const f=s.films.m1;f.countries=[];f.runtime=null;delete f.nightTags;const d=P.analyzeCandidates(s,c,c.slots[0],'m1');
  assert.equal(d.excluded.countriesUnknown,1);assert.equal(d.excluded.attentionUnknown,1);assert.equal(d.excluded.runtime,1);assert.equal(d.excluded.availability,1);assert.equal(Object.keys(d.fixable).length,0);
  const reasons=P.explainFilm(s,c,c.slots[0],'m1').join(' ');assert.match(reasons,/страна/);assert.match(reasons,/внимания/);assert.match(reasons,/длительность/);assert.match(reasons,/диске/);
});

test('азиатский фильтр работает по старым русским названиям и ISO без привязки к языку имени режиссёра',()=>{
  const s=state(),c=config(1);c.slots[0].director='1';c.slots[0].region='asia';c.slots[0].attention='medium';s.directors[1].name='大島渚';
  for(const country of ['Япония','Japan']){s.films.m1.countries=[country];assert.equal(P.generate(s,c).ok,true,country);}
  s.films.m1.countryCodes=['JP'];s.films.m1.countries=[];assert.equal(P.generate(s,c).ok,true);s.films.m1.countryCodes=['FR'];const r=P.generate(s,c);assert.match(r.message,/Другой кинематограф/);
});

test('ошибки закрепления и замены отличаются от отсутствия подходящих фильмов',()=>{
  const s=state(),c=config(1);c.slots[0].film='missing';c.slots[0].locked=true;let r=P.generate(s,c);assert.equal(r.issue.kind,'kept');assert.match(r.message,/больше не найден/);
  c.slots[0].locked=false;c.slots[0].film='m1';c.slots[0].director='1';r=P.generate(s,c,{replace:0});assert.equal(r.issue.kind,'replacement');assert.match(r.message,/Другого варианта нет/);
});

test('подбор объясняет слишком короткий лимит и недостаток разных фильмов/режиссёров',()=>{
  const s=state(),c=config(2);s.files={};c.limit=180;let r=P.generate(s,c);assert.equal(r.issue.kind,'time');assert.equal(r.issue.minimumTime,190);assert.match(r.message,/190/);
  c.limit=0;c.count=9;c.slots=Array.from({length:9},P.slot);r=P.generate(s,c);assert.match(r.message,/9 мест.*8 разных/);
  c.limit=480;c.count=4;c.slots=Array.from({length:4},P.slot);Object.values(s.films).forEach((f,i)=>{f.dir=i%2+1;f.directorIds=[f.dir];});r=P.generate(s,c);assert.match(r.message,/только 2 режиссёров/);c.repeat=true;assert.equal(P.generate(s,c).ok,true);
});

test('отказ generateNight не меняет библиотеку, оценки, черновик и утверждённые ночи',()=>{
  const s=svc(),c=config();s.state.films.m1.rating=9;s.saveNightDraft(c);c.slots[0].attention='medium';Object.values(s.state.films).forEach(f=>delete f.nightTags);const before=JSON.stringify(s.state);const r=s.generateNight(c);assert.equal(r.ok,false);assert.match(r.message,/отметка внимания/);assert.equal(JSON.stringify(s.state),before);
});

test('удаление ночи требует явного подтверждения и не меняет базу при отказе',()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
  const before=structuredClone(s.state),disk=fs.readFileSync(s.file,'utf8');
  for(const confirmed of [undefined,false,'true',1])assert.throws(()=>s.removeNight(id,confirmed),/Подтверди/);
  assert.throws(()=>s.removeNight('missing',true),/не найдена/);
  assert.deepEqual(s.state,before);assert.equal(fs.readFileSync(s.file,'utf8'),disk);
});

test('удаление разобранной ночи сохраняет просмотры, оценки, очередь, ближайшие и настоящие файлы после перезапуска',()=>{
  const s=svc(),c=config(3);c.slots.forEach((slot,i)=>slot.film=`m${i+1}`);
  const id=s.approveNight(c,'2026-11-04').nightId;
  s.setNightResult(id,0,'watched');s.rateNight(id,0,8);s.setNightResult(id,1,'dropped');s.rateNight(id,1,6);s.setNightResult(id,2,'skipped');
  const file=path.join(s.dir,'movie.mkv'),sub=path.join(s.dir,'movie.ru.srt');fs.writeFileSync(file,'movie bytes');fs.writeFileSync(sub,'subtitle bytes');
  s.state.files.local={id:'local',path:file,filmKey:'m1',state:'linked'};
  s.state.nightTransfers=[{id:'done',nid:id,status:'completed',source:file,target:file},{id:'closed',nid:id,status:'dismissed'}];s.save();
  const before=structuredClone(s.state);s.removeNight(id,true);
  const expected={...before,nights:[],activeNight:null};delete expected.morningPicks;assert.deepEqual(s.state,expected);
  assert.deepEqual(new Service({dir:s.dir}).state,expected);
  assert.equal(fs.readFileSync(file,'utf8'),'movie bytes');assert.equal(fs.readFileSync(sub,'utf8'),'subtitle bytes');
  assert.equal(s.state.films.m1.watched[0].nightId,id);assert.equal(s.state.films.m1.rating,8);assert.equal(s.state.films.m2.rating,6);assert.equal(s.state.films.m3.status,'queue');
});

test('удаление выбранного плана очищает только его ссылки, сохраняя черновик, шаблоны и другие ночи',()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const first=s.approveNight(c,'2026-11-04').nightId;
  const second=s.approveNight(c,'2026-11-05').nightId;s.saveNightTemplate('Шаблон',c);c.editingNightId=first;s.saveNightDraft(c);
  const before=structuredClone(s.state);s.removeNight(first,true);
  const expected=structuredClone(before);expected.nights=expected.nights.filter(n=>n.id!==first);delete expected.nightDraft.editingNightId;
  assert.deepEqual(s.state,expected);assert.equal(s.state.activeNight,second);
  assert.deepEqual(new Service({dir:s.dir}).state,expected);
});

test('незавершённый перенос блокирует удаление своей ночи и сохраняет журнал восстановления',()=>{
  for(const status of ['copying','verifying','deleting','failed','needs-recovery']){
    const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
    s.state.nightTransfers=[{id:'job',nid:id,status,sourceRestored:true}];s.save();
    const before=structuredClone(s.state);assert.throws(()=>s.removeNight(id,true),/незавершённый перенос/);assert.deepEqual(s.state,before);
    assert.deepEqual(new Service({dir:s.dir}).state,before);
  }
});

test('идущий перенос блокирует удаление, журнал другой ночи не мешает и не исчезает',()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
  s.transferBusy=true;assert.throws(()=>s.removeNight(id,true),/переноса/);s.transferBusy=false;
  s.state.nightTransfers=[{id:'other-job',nid:'other-night',status:'needs-recovery'}];s.removeNight(id,true);
  assert.deepEqual(s.state.nightTransfers,[{id:'other-job',nid:'other-night',status:'needs-recovery'}]);
});

test('ошибка записи при удалении оставляет план и его предпросмотр доступными',t=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
  s.transferPlans=new Map([['token',{plan:{nid:id}}]]);const before=structuredClone(s.state);
  t.mock.method(s,'save',()=>{throw Error('disk full');});assert.throws(()=>s.removeNight(id,true),/disk full/);
  assert.deepEqual(s.state,before);assert.deepEqual(new Service({dir:s.dir}).state,before);assert.ok(s.transferPlans.has('token'));
});

test('после удаления старый предпросмотр переноса отзывается, чужой сохраняется',()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
  s.transferPlans=new Map([['old',{plan:{nid:id}}],['other',{plan:{nid:'other-night'}}]]);s.removeNight(id,true);
  assert.deepEqual([...s.transferPlans.keys()],['other']);
});

test('удаление более поздней ночи не позволяет отменить ранний просмотр и потерять сохранённую оценку',()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const first=s.approveNight(c,'2026-11-04').nightId;
  s.setNightResult(first,0,'watched');s.rateNight(first,0,7);s.state.films.m1.rewatch=true;c.rewatch=true;
  const second=s.approveNight(c,'2026-11-05').nightId;s.setNightResult(second,0,'watched');s.rateNight(second,0,9);s.removeNight(second,true);
  const restored=new Service({dir:s.dir}),before=structuredClone(restored.state);
  assert.throws(()=>restored.setNightResult(first,0,null),/поздний просмотр/);assert.deepEqual(restored.state,before);
});

function nightRenderer(s){
  const vm=require('node:vm'),actions=new Map(),calls=[];
  const ui={state:structuredClone(s.state),files:new Map(),screen:'night',nightEditing:null};
  const context=vm.createContext({ui,NightPlanner:P,ArchiveCatalog:require('../src/archive'),
    titleOf:P.title,filmLine:f=>P.title(f)+' ('+f.year+')',directorNames:d=>[d.name],
    posterHtml:poster=>poster||'',diskTags:f=>ui.files.get(f.key)?.[0]?.subs?.langs.join(', ')||'',countryLabel:x=>x,document:{addEventListener(){}},render(){},
    esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    doState:async(method,...args)=>{calls.push([method,...args]);ui.state=structuredClone(s[method](...args));},
    say(){},
    on:fn=>{const id=`a${actions.size}`;actions.set(id,fn);return id;},
    call:async(method,...args)=>{calls.push([method,...args]);return method==='openEntry'?true:structuredClone(s[method](...args));}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../renderer/night-ui.js'),'utf8'),context);
  return {ui,calls,html:expression=>vm.runInContext(expression,context),click:async(html,label)=>{
    const button=[...html.matchAll(/<button\b[^>]*data-a="([^"]+)"[^>]*>([^<]*)<\/button>/g)].find(m=>m[2]===label);
    assert.ok(button,`button ${label} exists`);await actions.get(button[1])();
  }};
}

test('интерфейс удаления: открытие и отмена не вызывают сервис, подтверждение удаляет только выбранную ночь',async()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';s.state.films.m1.userTitle='<script>личное имя</script>';
  const id=s.approveNight(c,'2026-11-04').nightId,r=nightRenderer(s),before=structuredClone(s.state);
  await r.click(r.html('nightHistory()'),'Удалить ночь');assert.equal(r.ui.modal.nid,id);assert.equal(r.calls.length,0);
  const modal=r.html('nightModal()');assert.match(modal,/&lt;script&gt;личное имя&lt;\/script&gt;/);assert.match(modal,/Просмотры и оценки фильмов, очередь, ближайшие и все файлы сохранятся/);
  await r.click(modal,'Отмена');assert.equal(r.ui.modal,null);assert.deepEqual(s.state,before);assert.equal(r.calls.length,0);
  r.ui.nightView=id;r.ui.screen='night-prep';r.ui.nightEditing=id;r.ui.nightEdit={...structuredClone(c),editingNightId:id};
  await r.click(r.html('nRemoveButton(ui.state.nights[0])'),'Удалить ночь');
  await r.click(r.html('nightModal()'),'Да, удалить ночь');
  assert.deepEqual(r.calls,[['removeNight',id,true]]);assert.equal(s.state.nights.length,0);assert.equal(r.ui.modal,null);
  assert.equal(r.ui.nightView,null);assert.equal(r.ui.nightEditing,null);assert.equal(r.ui.nightEdit.editingNightId,undefined);assert.equal(r.ui.screen,'night');assert.equal(r.ui.nightRemoving,false);
});

test('интерфейс удаления сохраняет диалог и план при ошибке переноса',async()=>{
  const s=svc(),c=config(1);c.slots[0].film='m1';const id=s.approveNight(c,'2026-11-04').nightId;
  s.state.nightTransfers=[{id:'job',nid:id,status:'needs-recovery'}];const r=nightRenderer(s);
  await r.click(r.html('nightHistory()'),'Удалить ночь');
  await assert.rejects(r.click(r.html('nightModal()'),'Да, удалить ночь'),/незавершённый перенос/);
  assert.equal(r.ui.modal.nid,id);assert.equal(r.ui.nightRemoving,false);assert.equal(s.state.nights.length,1);
});

test('другой вариант перебирает все фильмы без повторов и останавливается при исчерпании',()=>{
  const s=state();let c=P.generate(s,config(1)).config;const seen=new Set([c.slots[0].film]);
  for(let i=0;i<7;i++){
    const before=structuredClone(c),r=P.generate(s,c,{replace:0,seed:i});assert.equal(r.ok,true);
    assert.deepEqual(c,before);assert.ok(!seen.has(r.config.slots[0].film));
    assert.deepEqual(new Set(r.config.rejectedFilms),seen);seen.add(r.config.slots[0].film);c=r.config;
  }
  const exhausted=P.generate(s,c,{replace:0});assert.equal(exhausted.ok,false);assert.equal(seen.size,8);
  assert.equal(exhausted.config.rejectedFilms.length,8);assert.match(exhausted.message,/уже отклонены/);
  const again=P.generate(s,exhausted.config);assert.equal(again.ok,false);assert.match(again.message,/Сбросить всё/);
});

test('отказ действует на всю ночь при пересборке, смене условий и перестановке мест',()=>{
  const s=state(),c=P.generate(s,config(2)).config,old=c.slots[0].film;
  let r=P.generate(s,c,{replace:0});assert.equal(r.ok,true);assert.equal(r.config.slots[1].film,c.slots[1].film);
  r.config.slots.reverse();r.config.source='all';r.config.repeat=true;r.config.limit=0;
  r=P.generate(s,r.config,{seed:99});assert.equal(r.ok,true);assert.ok(!r.config.slots.some(s=>s.film===old));
  r=P.generate(s,r.config,{replace:1,seed:1});assert.equal(r.ok,true);assert.ok(!r.config.slots.some(s=>s.film===old));
});

test('сохраняются закрепления, строгие условия, совместимость старого черновика и проверка сохранённого набора',()=>{
  const s=state(),c=P.generate(s,config(2)).config;c.slots[1].locked=true;const fixed=c.slots[1].film;
  const r=P.generate(s,c,{replace:0});assert.equal(r.ok,true);assert.equal(r.config.slots[1].film,fixed);
  assert.deepEqual(P.check(s,r.config).errors,[]);assert.throws(()=>P.generate(s,r.config,{replace:1}),/открепи/);
  const refused=c.slots[0].film;r.config.slots[0].film=refused;
  assert.deepEqual(P.check(s,r.config).errors,[]); // The unchanged card remains valid when no replacement was found.
  const strict={...r.config,availability:'only'};assert.equal(P.generate(s,strict).ok,false);
  assert.doesNotThrow(()=>P.validate(config()));
  for(const rejectedFilms of [null,'m1',[null],[1],['']])assert.throws(()=>P.validate({...config(),rejectedFilms}),/отклонённых/);
});

test('отказы переживают перезапуск, но не переносятся в шаблон и очищаются сбросом',()=>{
  const s=svc(),c=P.generate(s.state,config(1)).config;s.saveNightDraft(c);
  const before=structuredClone(s.state),r=s.generateNight(c,{replace:0});assert.equal(r.ok,true);
  for(const key of Object.keys(before).filter(k=>k!=='nightDraft'))assert.deepEqual(s.state[key],before[key],key);
  const restored=new Service({dir:s.dir});assert.deepEqual(restored.state.nightDraft.rejectedFilms,[c.slots[0].film]);
  restored.saveNightTemplate('Условия',restored.state.nightDraft);assert.equal(restored.state.nightTemplates[0].config.rejectedFilms,undefined);
  restored.resetNightDraft();assert.equal(restored.state.nightDraft.rejectedFilms,undefined);
  const fresh=restored.generateNight({...config(1),slots:[{...P.slot(),director:String(s.state.films[c.slots[0].film].dir)}]});
  assert.equal(fresh.ok,true);assert.equal(fresh.config.slots[0].film,c.slots[0].film);
});

test('без альтернатив отказ сохраняется на диске, не меняя выбранный набор и библиотеку',()=>{
  const s=svc(),c=config(1);c.availability='only';c.slots[0].film='m5';s.saveNightDraft(c);
  const before=structuredClone(s.state),r=s.generateNight(c,{replace:0});assert.equal(r.ok,false);
  assert.deepEqual(r.config.slots,c.slots);assert.deepEqual(new Service({dir:s.dir}).state.nightDraft.rejectedFilms,['m5']);
  for(const key of Object.keys(before).filter(k=>k!=='nightDraft'))assert.deepEqual(s.state[key],before[key],key);
  const retry=s.generateNight(r.config,{replace:0});assert.deepEqual(retry.config.rejectedFilms,['m5']);
});

test('renderer сохраняет отказы и сообщение при исчерпании, повторный клик не возвращает фильм',async()=>{
  const s=svc(),c=config(1);c.availability='only';c.slots[0].film='m5';s.saveNightDraft(c);const r=nightRenderer(s);
  await r.html('nGenerate(0)');assert.deepEqual(r.ui.nightEdit.rejectedFilms,['m5']);assert.match(r.ui.nightMessage,/уже отклонены/);assert.equal(r.ui.nightBusy,false);assert.equal(r.html('nSelect(null,0).length'),0);
  await r.html('nGenerate(0)');assert.deepEqual(r.ui.nightEdit.rejectedFilms,['m5']);assert.match(r.ui.nightMessage,/уже отклонены/);
  await r.html('nReset()');assert.equal(r.ui.nightEdit.rejectedFilms,undefined);assert.equal(r.ui.nightMessage,null);
});

test('отклонённый фильм можно вернуть через список или поиск, сохранив черновик',async t=>{
  const s=svc(),c=config(2);
  t.after(()=>fs.rmSync(s.dir,{recursive:true,force:true}));
  c.slots[0]={...c.slots[0],film:'m3',locked:true};
  c.slots[1].director='2';c.rejectedFilms=['m1','m2','m5'];
  s.state.films.m5.poster='/test-poster.jpg';
  s.state.files.a.subs={state:'other',langs:['spa','eng']};
  s.saveNightDraft(c);
  const r=nightRenderer(s);
  r.ui.files.set('m5',[r.ui.state.files.a]);
  await r.click(r.html('night()'),'Не предлагать в этой ночи · 3');
  const rejected=r.html('nightModal()');
  assert.match(rejected,/test-poster\.jpg/);
  assert.match(rejected,/Режиссёр 5 · 88 мин \(1 ч 28 мин\)/);
  assert.match(rejected,/spa, eng/);
  assert.match(rejected,/Есть на доступном диске/);
  assert.match(r.html('nightModal()'),/Фильм 1[\s\S]*Фильм 2/);
  const fail=t.mock.method(s,'save',()=>{throw Error('disk full');});
  await assert.rejects(r.click(r.html('nightModal()'),'Вернуть в подбор'),/disk full/);
  assert.deepEqual(s.state.nightDraft,c);
  assert.match(r.html('nightModal()'),/Фильм 1[\s\S]*Фильм 2/);
  fail.mock.restore();
  await r.click(r.html('nightModal()'),'Вернуть в подбор');
  assert.deepEqual(new Service({dir:s.dir}).state.nightDraft,{...c,rejectedFilms:['m2','m5']});
  r.ui.modal={type:'night-choose',index:1,query:'Фильм 2'};
  assert.match(r.html('nightModal()'),/Уже отклонён для этой ночи/);
  await r.click(r.html('nightModal()'),'Вернуть в подбор');
  assert.match(r.html('nightModal()'),/Подходят для этого места: 1/);
  assert.equal(r.ui.modal.query,'Фильм 2');
  assert.deepEqual(s.state.nightDraft,{...c,rejectedFilms:['m5']});
});

test('показать в папке открывает единственную доступную копию или предлагает выбрать путь',async t=>{
  const s=svc(),c=config(1);
  t.after(()=>fs.rmSync(s.dir,{recursive:true,force:true}));
  c.slots[0].film='m5';s.saveNightDraft(c);
  s.state.folders=[{path:'/archive',role:'archive'},{path:'/offline',status:'offline'}];
  s.state.files.b={...s.state.files.a,id:'b',path:'/archive/b.mkv',role:'normal'};
  s.state.files.c={...s.state.files.a,id:'c',path:'/offline/c.mkv',role:'normal'};
  const r=nightRenderer(s);
  await r.click(r.html('night()'),'Показать в папке');
  assert.deepEqual(r.calls,[['openEntry','a']]);
  r.ui.state.files.d={...r.ui.state.files.a,id:'d',path:'/local/d.mkv',role:'normal'};
  await r.click(r.html('night()'),'Показать в папке');
  const html=r.html('nightModal()');
  assert.match(html,/\/films\/a\.mkv/);assert.match(html,/\/local\/d\.mkv/);
  assert.doesNotMatch(html,/\/offline\/|\/archive\//);
  await r.click(html,'Показать эту копию');
  assert.deepEqual(r.calls,[['openEntry','a'],['openEntry','a']]);
  delete r.ui.state.files.a;delete r.ui.state.files.d;
  assert.doesNotMatch(r.html('night()'),/>Показать в папке</);
});

test('в ближайшие из подбора и поиска: сохраняется список, а черновик и очередь прежние',async t=>{
  const s=svc(),c=config(1);
  t.after(()=>fs.rmSync(s.dir,{recursive:true,force:true}));
  c.slots[0]={...c.slots[0],film:'m5',locked:true,source:'rest'};
  s.saveNightDraft(c);
  const r=nightRenderer(s);
  const before=structuredClone(s.state.films);
  await r.click(r.html('night()'),'В ближайшие');
  assert.match(r.html('night()'),/disabled>Уже в ближайших/);
  r.ui.modal={type:'night-choose',index:0,query:'Фильм 6'};
  await r.click(r.html('nightModal()'),'В ближайшие');
  assert.equal(r.ui.modal.query,'Фильм 6');
  assert.match(r.html('nightModal()'),/disabled>Уже в ближайших/);
  const restored=new Service({dir:s.dir});
  assert.deepEqual(restored.state.nightDraft,c);
  assert.deepEqual(restored.state.films,before);
  for(const key of ['m5','m6'])assert.equal(restored.state.near.filter(entry=>entry.ids.includes(key)).length,1);
});

test('подсказки появляются после последнего результата и сбрасываются при отмене и удалении',()=>{
  const s=svc(),c=config(2);
  c.slots[0].film='m1';c.slots[1].film='m2';
  const {nightId}=s.approveNight(c,'2026-11-04');
  s.setNightResult(nightId,0,'watched');
  assert.equal(s.state.morningPicks,undefined);
  s.setNightResult(nightId,1,'skipped');
  assert.equal(new Service({dir:s.dir}).state.morningPicks.nightId,nightId);
  s.setNightResult(nightId,1,null);
  assert.equal(s.state.morningPicks?.nightId,undefined);
  s.setNightResult(nightId,1,'dropped');
  s.removeNight(nightId,true);
  assert.equal(s.state.morningPicks,undefined);
});

test('отдельные оценки объединяются до конца разбора, закрытие сохраняется до следующего просмотра',()=>{
  const s=svc();
  s.setFilmStatus('m1','watched');s.setFilmStatus('m2','watched');s.setFilmStatus('m3','dropped');
  s.finishReview('m1');
  const r=new Service({dir:s.dir});
  r.finishReview('m2');r.finishReview('m3');
  assert.deepEqual(r.state.morningPicks,{keys:['m1','m2'],collecting:false});
  r.dismissMorningPicks();
  assert.equal(new Service({dir:s.dir}).state.morningPicks,undefined);
  r.setFilmStatus('m4','watched');r.finishReview('m4');
  assert.deepEqual(r.state.morningPicks.keys,['m4']);
});

test('пересборка меняет весь свободный состав даже при сильных предпочтениях',()=>{
  const s=state(),c=config();
  s.near.push({key:'n4',ids:['m4']});
  for(const f of Object.values(s.films)){
    f.wish=f.dir<=4;
    s.files[f.key]={...s.files.a,id:f.key,path:'/films/'+f.key+'.mkv',filmKey:f.key};
  }
  const variants=new Set();
  for(let seed=1;seed<=20;seed++){
    variants.add(P.generate(s,c,{seed}).rows.map(f=>f.key).sort().join(','));
  }
  assert.ok(variants.size>1);
  const first=P.generate(s,c,{seed:1});
  const next=P.generate(s,first.config,{seed:2});
  assert.equal(next.ok,true);
  assert.equal(new Set([...first.rows,...next.rows].map(f=>f.key)).size,8);
  assert.deepEqual(next.config.rejectedFilms||[],[]);
  assert.deepEqual(next.errors,[]);
});

test('пересборка сохраняет закрепление и возвращает только необходимые повторы',()=>{
  const s=state(),c=config(3);
  c.source='near';c.slots[0].film='m1';c.slots[0].locked=true;
  const first=P.generate(s,c);
  s.near.push({key:'n4',ids:['m4']});
  const next=P.generate(s,first.config);
  assert.equal(next.config.slots[0].film,'m1');
  assert.ok(next.rows.some(f=>f.key==='m4'));
  assert.deepEqual(next.errors,[]);
  s.near.pop();
  assert.equal(P.generate(s,first.config).ok,true);
});

test('обязательные фильмы занимают совместимые места, пересборка меняет остальные',()=>{
  const s=state(),c=config();
  c.requiredFilms=['m1','m2'];
  c.source='mix';c.nearCount=2;
  c.slots[2].director='1';
  c.slots[0].film='m5';c.slots[0].locked=true;
  const r=P.generate(s,c,{seed:12});
  assert.equal(r.ok,true,r.message);
  assert.deepEqual(r.errors,[]);
  assert.equal(r.rows[0].key,'m5');
  assert.equal(r.rows[2].key,'m1');
  assert.ok(r.rows.some(f=>f.key==='m2'));
  assert.equal(r.rows.filter(f=>f.near).length,2);
  const next=P.generate(s,r.config,{seed:13});
  assert.equal(next.ok,true);
  assert.deepEqual(next.errors,[]);
  assert.equal(new Set([...r.rows,...next.rows].map(f=>f.key)).size,5);
  assert.throws(()=>P.generate(s,next.config,{replace:2}),/обязательных/);
  const free=next.rows.findIndex(f=>!['m1','m2','m5'].includes(f.key));
  const swap=P.generate(s,next.config,{replace:free});
  assert.equal(swap.ok,true);
  next.rows.forEach((f,i)=>assert.equal(swap.rows[i].key===f.key,i!==free));
});

test('порядок всей ночи учитывает нагрузку, внимание, длительность и закрепления',()=>{
  const s=state(),c=config();
  c.requiredFilms=['m1','m2','m3','m4'];
  for(const [mode,expected] of Object.entries({ascending:[1,1,0,0],descending:[0,0,1,1],alternate:[1,0,1,0]})){
    c.sequence=mode;
    for(let seed=0;seed<12;seed++){
      const r=P.generate(s,c,{seed});
      assert.deepEqual(r.rows.map(f=>s.films[f.key].dir%2),expected,mode);
    }
  }
  c.sequence='random';
  const orders=new Set(Array.from({length:10},(_,seed)=>P.generate(s,c,{seed}).rows.map(f=>f.key).join()));
  assert.ok(orders.size>1);
  c.sequence='auto';
  s.films.m1.nightTags.attention='focused';
  s.films.m4.runtime=100;
  assert.deepEqual(P.generate(s,c).rows.map(f=>f.key),['m1','m4','m2','m3']);
  c.slots[3].film='m1';c.slots[3].locked=true;
  c.slots[0].country='JP';
  const r=P.generate(s,c);
  assert.deepEqual(r.rows.map(f=>f.key),['m3','m4','m2','m1']);
});

test('обязательные фильмы не обходят фильтры, отказы и общие ограничения',()=>{
  const s=state(),c=config(2);
  c.requiredFilms=['m1','m2'];
  function failure(pattern){
    const before=structuredClone(c),r=P.generate(s,c);
    assert.equal(r.ok,false);assert.match(r.message,pattern);
    assert.deepEqual(c,before);assert.deepEqual(r.config,before);
  }
  c.requiredFilms.push('m3');failure(/больше/);c.requiredFilms.pop();
  c.rejectedFilms=['m1'];failure(/отклонён/);c.rejectedFilms=[];
  c.source='mix';c.nearCount=1;failure(/пропорцию/);c.source='all';
  c.limit=180;failure(/190/);c.limit=480;
  c.slots[0].director='3';failure(/одни и те же места/);
  c.slots[1].director='3';failure(/нет подходящего места/);
  c.slots=[P.slot(),P.slot()];
  s.films.m1.directorIds=[1,2];failure(/режиссёра/);c.repeat=true;
  s.near=[{key:'or',ids:['m1','m2']}];failure(/или/);
  c.requiredFilms=['m1','m1'];assert.throws(()=>P.validate(c),/обязательных/);
  c.requiredFilms=[];c.sequence='unknown';assert.throws(()=>P.validate(c),/порядок/);
});

test('черновик, шаблон, утверждение и сброс учитывают обязательный состав',()=>{
  const s=svc(),c=config(2);c.sequence='descending';c.requiredFilms=['m3'];
  c.slots[0].film='m1';c.slots[1].film='m2';
  assert.throws(()=>s.approveNight(c,'2026-12-26'),/обязательный/);
  s.saveNightDraft(c);s.saveNightTemplate('Порядок',c);
  const restored=new Service({dir:s.dir});
  assert.deepEqual(restored.state.nightDraft.requiredFilms,['m3']);
  const template=restored.state.nightTemplates[0].config;
  assert.equal(template.requiredFilms,undefined);assert.equal(template.sequence,'descending');
  const r=restored.generateNight(c);
  const id=restored.approveNight(r.config,'2026-12-26').nightId;
  assert.throws(()=>restored.reviseNight(id,c),/обязательный/);
  restored.resetNightDraft();
  assert.equal(restored.state.nightDraft.requiredFilms,undefined);
  assert.deepEqual(restored.state.nights[0].config.requiredFilms,['m3']);
});

test('обязательные фильмы через поиск и карточку места',async()=>{
  const s=svc(),r=nightRenderer(s);
  await r.click(r.html('night()'),'Добавить фильм');
  r.ui.modal.query='Фильм 2 2001';
  await r.click(r.html('nightModal()'),'Добавить в ночь');
  assert.deepEqual(s.state.nightDraft.requiredFilms,['m2']);
  await r.click(r.html('nightModal()'),'Готово');
  await r.click(r.html('night()'),'Подобрать / пересобрать свободные');
  const first=s.state.nightDraft.slots.find(slot=>slot.film!=='m2').film;
  await r.click(r.html('night()'),'Оставить в ночи');
  assert.deepEqual(s.state.nightDraft.requiredFilms,['m2',first]);
  await r.click(r.html('night()'),'Убрать из обязательных');
  assert.deepEqual(s.state.nightDraft.requiredFilms,[first]);
});

test('одиночная замена учитывает новый обязательный фильм и отказы',()=>{
  const s=state(),c=config(2);
  c.slots[0].film='m1';c.slots[1].film='m2';
  c.requiredFilms=['m8'];
  const r=P.generate(s,c,{replace:0});
  assert.equal(r.ok,true);
  assert.deepEqual(r.rows.map(f=>f.key),['m8','m2']);
  assert.deepEqual(r.config.rejectedFilms,['m1']);
});

test('три обязательных фильма дополняются четвёртым с учётом времени и отказов',()=>{
  const s=state(),c=config();
  c.requiredFilms=['m1','m2','m3'];c.limit=388;
  c.rejectedFilms=['m4'];
  const result=P.generate(s,c);
  assert.equal(result.ok,true);
  assert.equal(result.total,388);
  assert.deepEqual(result.rows.map(f=>f.key).sort(),['m1','m2','m3','m5']);
  c.limit--;
  assert.equal(P.generate(s,c).ok,false);
});
