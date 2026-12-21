(()=>{
'use strict';
const $=id=>document.getElementById(id);
const {styles,languages,num,esc,date}=window.TUBE;
const engine=window.NR_OPPORTUNITIES;
const labels={recommended:'Хорошая точка входа',rpm_unknown:'Осталось проверить RPM',early:'Мало новичков',
  insufficient:'Недостаточно данных',crowded:'Много конкурентов',weak:'Слабый рост',cooling:'Рост замедлился',
  rpm_low:'RPM ниже порога',pending:'Ожидает проверки',stale:'Замер устарел'};
const reasons={recommended:'Новички набирают просмотры, приток конкурентов ограничен, оценки RPM прошли порог.',
 rpm_unknown:'Условия по росту и конкуренции выполнены. Нужны данные о доходности двух каналов.',
 early:'Есть растущий канал, но пока мало сопоставимых новичков.',
 crowded:'Приток новых каналов или число повторяющихся заголовков выше порога.',
 weak:'Недостаточная доля успешных новичков или индекс ниже 65.',
 cooling:'Среди вошедших за 45 дней растут меньше половины.',
 rpm_low:'Нет двух оценок от $4 или медиана ниже $4.',
 pending:'Радар ещё не измерил конкуренцию по этой теме. Автоматический отбор идёт каждый день.',
 stale:'Данным больше недели. Перед решением нужен свежий замер.',
 insufficient:'Нужен повторный поиск или больше свежих заголовков и сопоставимых каналов.'};
const order=['recommended','rpm_unknown','early','insufficient','pending','stale','cooling','weak','crowded','rpm_low'];
const money=v=>Number.isFinite(v)?'$'+v.toFixed(2):'нет данных';
const others=r=>r.rivals.filter(c=>c.id!==r.item.anchor.id).length;
const market=i=>(languages[i.language]||i.language.toUpperCase())+' · '+i.country;
const format=i=>styles[i.format]||i.format;
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))||fallback}catch{return fallback}};
const saved=new Set(read('tube:topics',[]));
const rpmKey='nr:opportunityRpm:v1';
const entered=read(rpmKey,{});
const link=(url,title)=>`<a href="${esc(url)}" target="_blank" rel="noopener">${esc(title)} ↗</a>`;
const channel=c=>link('https://www.youtube.com/channel/'+encodeURIComponent(c.id),c.title);
const video=(id,title)=>link('https://www.youtube.com/watch?v='+encodeURIComponent(id),title);
let data,rows=[],stage='all',limit=12;
function switchMode(feed){
  $('studio').hidden=true;
  for(const b of document.querySelectorAll('[data-studio]')){ b.classList.remove('active');b.setAttribute('aria-pressed','false'); }
  $('referenceFeed').hidden=!feed;
  $('discover').hidden=feed;
  for(const [id,active] of [['feedMode',feed],['discoverMode',!feed]]){
    $(id).classList.toggle('active',active);
    $(id).setAttribute('aria-pressed',String(active));
  }
}
$('feedMode').onclick=()=>switchMode(true);
$('discoverMode').onclick=()=>switchMode(false);
function prepare(){
  const now=Date.now();
  rows=data.items.filter(i=>i.anchor.proof).map((item,index)=>{
    let result=data.results[item.id];
    if(result){
      const evidence=result.rpm.evidence||[];
      const updated=engine.rpmEvidence(result.item,result.rivals,[],{},now,entered);
      const merged=new Map([...evidence,...updated.evidence].map(e=>[e.channelId,e]));
      const list=[...merged.values()].sort((a,b)=>a.value-b.value);
      const observed=list.length?(list[Math.floor(list.length/2)].value+list[Math.floor((list.length-1)/2)].value)/2:null;
      result={...result,rpm:{...result.rpm,count:list.length,evidence:list,observed}};
    }
    const status=result?engine.status(result,now):now-Date.parse(item.anchor.measured)>=7*86400000?'stale':'pending';
    return {item,result,status,index,low:engine.lowCompetition(result,now)};
  });
  const screened=rows.filter(x=>x.item.mined);
  const low=rows.filter(x=>x.low);
  $('autoReport').textContent='Повторяющихся тем · '+screened.length+'   /   Низкая конкуренция · '+low.length+'   /   Из них с RPM от $4 · '+low.filter(x=>x.status==='recommended').length;
  const count=s=>rows.filter(r=>r.status===s).length;
  $('funnel').innerHTML=[[data.scanned,'каналов вне витрины','all'],[data.signals,'каналов прошли все пороги','all'],
    [rows.filter(r=>r.result&&r.status!=='stale').length,'подниш с замером за неделю','measured'],
    [count('recommended'),'хороший вход · RPM ≥ $4','recommended']]
    .map(([n,label,key])=>`<button data-stage="${key}"><strong>${n}</strong>${label}</button>`).join('');
  $('scanDate').innerHTML=`<span class="live-dot"></span> Ежедневный автопоиск<strong>${date(data.date)} · ${new Date(data.date).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})} мск</strong><small>Сбор YouTube ${date(data.collected)} · запросов ${data.searches}<br>Исключено каналов витрины ${data.excluded}</small>`;
  $('scanNote').textContent=[data.unavailable?'YouTube прервал замер. Сохранили доступные данные.':'',
    now-Date.parse(data.collected)>2*86400000?'Сбор каналов задерживается.':'',
    !count('recommended')?'Пока ни одна подниша не прошла все проверки.':'',
    !data.provider?'Автозагрузка RPM NexLev отключена. Справочный RPM не даёт рекомендации.':''].filter(Boolean).join(' ');
  render();
}
function card({index,item:i,status,result:r,low}){
  const a=i.anchor;
  const badge=a.proof?('Минимум '+a.proof.min.toLocaleString('ru-RU')+' · '+a.proof.count+' видео'):engine.compactGroup(i)?'Малая группа · проверить рынок':i.mined?'Автопоиск · каналов '+i.sample.length:a.steady?'Устойчивый спрос':a.jump?'Прострел ×'+(a.views/a.baseline).toFixed(1):'Хит от 100 тыс.';
  return `<article class="card">
   <button class="preview" data-open="${index}" aria-label="Разбор подниши ${esc(i.label)}"><img loading="lazy" src="https://i.ytimg.com/vi/${encodeURIComponent(a.videoId)}/mqdefault.jpg" alt=""><span class="score">${badge}</span></button>
   <div class="content">
   <div class="topic-meta">${esc(market(i))} · ${esc(format(i))}</div>
   <h2>${esc(i.label||i.query)}</h2>
   <div class="channel"><b>${channel(a)}</b>${num(a.subs)} подписчиков</div>
   <div class="topic-stats"><span><strong>${num(a.views)}</strong>у ролика</span><span><strong>${num(a.median)}</strong>медиана</span><span><strong>${money(r?.rpm.observed??i.baseline)}</strong>${r?.rpm.count?'RPM · каналов '+r.rpm.count:'справ. RPM'}</span></div>
   <div class="decision ${status}">${status==='pending'&&!i.refined&&!i.mined?'Уточняем запросы':labels[status]}</div>
   <div class="topic-meta">${r?'Других прямых конкурентов '+others(r)+' · в выборке растут '+(r.reading.growing??'—')+' из '+(r.reading.comparable??'—'):'Видео '+date(a.published)+' · замер '+date(a.measured)}</div>
   ${low?'<div class="decision recommended">Низкая конкуренция в выборке</div>':''}
   ${i.mined?'<div class="topic-meta">Сильный результат в каталоге · '+i.sample.filter(x=>x.strong).length+' из '+i.sample.length+'</div>':''}
   <div class="actions-row"><button data-analyze="${index}">Подробный анализ</button><button data-open="${index}">Открыть разбор →</button><button data-save="${index}" aria-pressed="${saved.has(i.id)}">${saved.has(i.id)?'★ Сохранено':'☆ Сохранить'}</button></div>
   </div></article>`;
}
function render(){
  const q=$('findNiche').value.toLowerCase().trim();
  const sort=$('orderFilter').value;
  const filtered=rows.filter(({item:i,result,status,low})=>{
    if($('marketFilter').value && $('marketFilter').value!==market(i) || $('formatFilter').value && $('formatFilter').value!==format(i)) return false;
    if(q && ![i.label,i.anchor.title,i.anchor.videoTitle,...i.queries].join(' ').toLowerCase().includes(q)) return false;
    return stage==='compact'&&engine.compactGroup(i)||stage==='min'&&low&&status==='recommended'||stage==='low'&&low||stage==='mined'&&i.mined||stage==='all'||stage===status||stage==='measured'&&result&&status!=='stale'||stage==='steady'&&i.anchor.steady||
      stage==='peers'&&i.peers?.length||stage==='tiny'&&i.anchor.subs<=10000||stage==='saved'&&saved.has(i.id);
  }).sort((a,b)=>{
    const x=a.item.anchor,y=b.item.anchor;
    if(sort==='fresh')return (y.found||'').localeCompare(x.found||'');
    if(sort==='small')return x.subs-y.subs;
    if(sort==='views')return y.views-x.views;
    const band=x=>x.low&&x.status==='recommended'?0:x.status==='recommended'?1:x.low&&x.status==='rpm_unknown'?2:x.status==='rpm_unknown'?3:x.status==='early'?4:x.status==='pending'&&x.item.mined?5:6+order.indexOf(x.status);
    return band(a)-band(b)||(a.low&&b.low?others(a.result)-others(b.result):0)||(b.result?.reading.score||0)-(a.result?.reading.score||0)||engine.priority(b.item)-engine.priority(a.item);
  });
  $('topicCount').textContent='Подниши · '+filtered.length+' из '+rows.length;
  $('topics').innerHTML=filtered.slice(0,limit).map(card).join('');
  $('nextTopics').hidden=filtered.length<=limit;
  $('noTopics').hidden=filtered.length>0;
  $('noTopics').textContent=stage==='low'?'Пока нет полных замеров, прошедших порог низкой конкуренции. Маленькая выборка не доказывает свободный вход.':['recommended','min'].includes(stage)?'По текущим фильтрам нет подниш с подтверждённым входом и RPM от $4. Откройте замеры конкурентов, чтобы увидеть причины.':'Нет совпадений. Попробуйте сбросить фильтры.';
  for(const b of $('stages').querySelectorAll('button')) b.classList.toggle('on',b.dataset.stage===stage);
}
function detail({item:i,result:r,status,index}){
  const a=i.anchor,score=r?.reading;
  const params=new URLSearchParams(engine.scopeFor(i));
  if(!i.refined&&!i.mined)params.set('query',a.videoTitle.split(/\s+/).slice(0,10).join(' '));
  const rivals=r?.rivals.map(c=>{
    const row=score.entrants?.find(e=>e.id===c.id);
    const evidence=r.rpm.evidence.find(e=>e.channelId===c.id);
    return `<li>${channel(c)}${c.id===r.item.anchor.id?' (исходный канал)':''} · ${row?(row.state==='growing'?'растёт':'слабый рост')+' · медиана '+num(row.ordinary):'вне сопоставимой выборки'}
      ${evidence?' · '+money(evidence.value)+' ('+esc(evidence.kind)+(evidence.entered?', вручную':'')+')':''}</li>`;
  }).join('');
  $('detailBody').innerHTML=`<div class="topic-detail"><span class="decision ${status}">${labels[status]}</span>
    <h2>${esc(i.label||i.query)}</h2>${esc(market(i))} · ${esc(format(i))}
    <p>${esc(status==='early'&&others(r)===0?'В выборке растёт только исходный канал. Повторяемость успеха у других новичков не подтверждена.':status==='insufficient'&&score.reason||reasons[status])}</p>
    ${i.mined?'<h3>Как радар нашёл тему</h3><p>Повторяется «'+esc(i.query)+'». Учитываем и слабые результаты. У каждого автора показан лучший совпавший ролик. Возраст канала по неполной истории может быть занижен.</p><ul>'+i.sample.map(c=>'<li>'+channel(c)+' · видео по теме '+c.titles+' · '+video(c.videoId,num(c.views)+' просмотров')+' · '+date(c.measured)+(c.strong?' · сильный результат':'')+'</li>').join('')+'</ul><p>В индексе учитывается только отдельный поиск на YouTube.</p>':''}
    ${r?.independent?'<p>Исходный канал исключён. По теме совпало '+r.topical+', по формату и теме — '+others(r)+'. '+(engine.lowCompetition(r)?'Конкуренция в выборке низкая.':'Порог низкой конкуренции не пройден.')+'</p>':''}
    <h3>Что привлекло внимание</h3>
    ${video(a.videoId,a.videoTitle)}<p>${channel(a)} · ${num(a.subs)} подписчиков · ${num(a.views)} просмотров за период с ${date(a.published)} по ${date(a.measured)}.</p>
    <p>${a.steady?'Медиана '+a.sample+' роликов за 7–45 дней — '+num(a.median).replace(/\.$/,'')+'. ':''}${a.jump?'Ролик набрал в '+(a.views/a.baseline).toFixed(1)+' раза больше обычного. Медиана других видео — '+num(a.baseline).replace(/\.$/,'')+'. ':''}${a.breakout?'Ролик набрал больше 100 тыс. просмотров при небольшой аудитории.':''}</p>
    <p>${a.ageKnown?'Первая длинная публикация':'История неполная. Самое раннее видимое длинное видео'} · ${date(a.first)}<br>В каталоге с ${date(a.found)} · запрос «${esc(a.via)}» ${a.seed?video(a.seed,'Ролик из витрины'):''}</p>
    ${i.examples.length?'<p>Другие находки по теме · '+i.examples.map(channel).join(', ')+'</p>':''}
    ${i.peers?.length?`<h3>Похожие каналы из каталога</h3>
    <p>Совпали рынок, формат и тематика. Эта подборка помогает планировать поиск. В индекс входа она не входит.</p>
    <ul>${i.peers.map(c=>`<li>${channel(c)} · ${num(c.subs)} подписчиков · ${date(c.measured)}<br>${video(c.videoId,c.videoTitle)}</li>`).join('')}</ul>`:''}
    <h3>Проверка конкурентов</h3>
    <p>${i.refined||i.mined?'Запросы по поднише · '+esc(i.queries.join(' / ')):'Уточняем поисковые фразы по заголовкам канала.'}</p>
    ${r?`<p>Замер ${date(r.date)} · запросов ${r.searches}, из них по найденным конкурентам ${r.hops}. Проверено ${r.checked} из ${r.eligible} каналов. Других прямых конкурентов ${others(r)}. Формат не определён у ${r.uncertain.length}. ${r.rivals.length>others(r)?"В статистику роста включён исходный канал.":""}</p>
      ${r.partial?'<p>Замер неполный. Его нельзя использовать для оценки входа.</p>':`<div class="detail-grid"><div><strong>${score.score??'—'}</strong><small>вход из 100</small></div><div><strong>${score.growing??'—'} / ${score.comparable??'—'}</strong><small>растут</small></div><div><strong>${r.weeklyPressure??'—'}</strong><small>пришли за неделю</small></div></div>
      <p>${r.recent.comparable?'Среди новичков за 45 дней растут '+r.recent.growing+' из '+r.recent.comparable+'.':'За 45 дней нет сопоставимых новичков.'} Каналов со схожими заголовками за неделю — ${r.cloneChannels}.</p>`}
      ${rivals?'<ul>'+rivals+'</ul>':''}
      ${r.uncertain.length?'<details><summary>Совпали по теме, формат не проверен</summary><ul>'+r.uncertain.map(c=>'<li>'+channel(c)+' '+(c.video?video(c.video,'Ролик'):'')+'</li>').join('')+'</ul></details>':''}`:''}
    <h3>RPM прямых конкурентов</h3>
    <p>${r?.rpm.count?'Медиана '+money(r.rpm.observed)+' · каналов с оценкой '+r.rpm.count+'.':'Нет оценок для прямых конкурентов.'} Справочный ориентир по категории — ${money(i.baseline)}. Он не подтверждает доходность подниши.</p>
    ${rivals?`<form id="rpmForm"><label>Канал<select name="channel">${r.rivals.map(c=>`<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('')}</select></label>
    <label>Источник<select name="kind"><option value="nexlev">NexLev</option><option value="youtube_analytics">YouTube Studio</option></select></label>
    <label>RPM длинных видео, $<input type="number" step="0.01" min="0" required name="rpm"></label>
    <button>Сохранить в этом браузере</button></form>`:''}
    <a class="primary" href="./#report?${esc(params.toString())}">Открыть проверку подниши ↗</a></div>`;
  if($('rpmForm')) $('rpmForm').onsubmit=e=>{
    e.preventDefault();
    const form=new FormData(e.target);
    entered[form.get('channel')]={kind:form.get('kind'),value:Number(form.get('rpm')),date:new Date().toISOString()};
    try{localStorage.setItem(rpmKey,JSON.stringify(entered))}catch{e.target.append('Не удалось сохранить данные.');return}
    prepare();detail(rows[index]);
  };
  if(!$('detail').open)$('detail').showModal();
  $('detail').scrollTop=0;
}
$('topics').onclick=e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.analyze)return window.openRadarChannel(rows[b.dataset.analyze].item.anchor.id,rows[b.dataset.analyze].item);
  if(b.dataset.open!=null)return detail(rows[b.dataset.open]);
  const id=rows[b.dataset.save].item.id;
  saved.has(id)?saved.delete(id):saved.add(id);
  try{localStorage.setItem('tube:topics',JSON.stringify([...saved]))}catch{$('scanNote').textContent='Браузер не разрешил сохранить поднишу.'}
  render();
};
$('stages').onclick=$('funnel').onclick=e=>{
  const b=e.target.closest('[data-stage]');
  if(!b)return;
  stage=b.dataset.stage;
  if(stage==='reset'||b.closest('#funnel')){
    for(const id of ['marketFilter','formatFilter','findNiche','orderFilter']) $(id).value='';
    if(stage==='reset')stage='all';
  }
  limit=12;render();
};
for(const id of ['marketFilter','formatFilter','findNiche','orderFilter']) $(id).oninput=()=>{limit=12;render()};
$('nextTopics').onclick=()=>{limit+=12;render()};
async function load(){
  try{
    const response=await fetch('data/discovery.json',{cache:'no-store'});
    if(!response.ok)throw Error();
    data=await response.json();
    for(const [id,fn] of [['marketFilter',market],['formatFilter',format]]){
      const select=$(id),old=select.value;
      select.length=1;
      for(const value of [...new Set(data.items.map(fn))].sort()) select.add(new Option(value,value));
      select.value=old;
    }
    prepare();
  }catch{
    $('scanDate').textContent='Не удалось обновить результаты. Повторите загрузку.';
  }
}
$('reload').addEventListener('click',load);
load();
})();
