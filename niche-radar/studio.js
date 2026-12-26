(()=>{
'use strict';
const $=id=>document.getElementById(id);
const {num,date,esc:e,styles,languages}=window.TUBE;
const model=window.RadarStudio,engine=window.NR_OPPORTUNITIES;
const panel=$('studioPanel'),msg=$('studioMessage');
const label={month:'Без лица · 30 дней · ×3',hits:'Radar Tube · Стабильные каналы',audit:'Разбор ниши и канала',compare:'Сравнение и план'};
const fmt=f=>styles[f]||f||'Формат неизвестен';
const lang=l=>languages[l]||l?.toUpperCase()||'—';
const money=v=>Number.isFinite(v)?'$'+v.toFixed(2):'—';
const url=(id,channel=false)=>'https://www.youtube.com/'+(channel?'channel/':'watch?v=')+encodeURIComponent(id);
const ext=(id,title,channel=false)=>`<a href="${url(id,channel)}" target="_blank" rel="noopener">${e(title)} ↗</a>`;
const media=v=>`<a class="film" target="_blank" rel="noopener" href="${url(v[0])}"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/${encodeURIComponent(v[0])}/mqdefault.jpg"><strong>${num(v[2])} · ${date(v[3])}</strong>${e(v[1])}</a>`;
const stats=items=>'<div class="numbers">'+items.map(([a,b])=>`<div><b>${e(a)}</b>${e(b)}</div>`).join('')+'</div>';
const grid=(titles,rows)=>`<div class="scrollTable"><table><thead><tr>${titles.map(x=>'<th>'+e(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))||d}catch{return d}};
const key=()=>{try{return $('studioKey').value.trim()||localStorage.getItem('nr:apiKey')||''}catch{return $('studioKey').value.trim()}};
const chosen=new Set(read('radar:shortlist',[]));
const lookup=new Map(),reports=new Map();
let channels=[],markets,rates,db,mode,current,loading,version=0;
const fetchData=async p=>{const r=await fetch(p,{cache:'no-store'});if(!r.ok)throw Error();return r.json()};
function load(){
 if(!loading)loading=Promise.all(['data/studio.json','data/discovery.json','collector/markets.json','collector/rpm_baseline.json', 'data/month.json','data/daily.json'].map(fetchData)).then(([index,discovery,m,r,tracked,daily])=>{
   markets={...m,pt:[...new Set([...m.pt,'BR'])]};rates=r;db=discovery;
   const indexed=new Map(index.rows.map(c=>[c.id,c]));
   for(const c of [...tracked,...daily.rows]){
    if(c.faceless!==true||model.days(new Date().toISOString(),c.checked)>=30)continue;
    const min=Math.min(...c.videos.map(v=>v[2]));
    const proof=c.known&&c.videos.length>=3&&min>=5000&&min>c.subs?{min,count:c.videos.length}:null;
    const old=indexed.get(c.id);
    if(!old||Date.parse(c.measured)>=Date.parse(old.measured))indexed.set(c.id,{...old,...c,proof});
   }
   channels=[...indexed.values()].map(model.summarize).filter(c=>model.days(new Date().toISOString(),c.measured)<31);
   lookup.clear();
   for(const c of channels)lookup.set(c.id,c);
   $('studioStamp').textContent='YouTube • '+date(index.date)+' • '+num(channels.length)+' каналов в индексе'+(daily.date?' • Поиск без привязки к теме '+new Date(daily.date).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})+' · прошли проверку в этом запуске '+daily.rows.filter(c=>c.measured===daily.date).length+(daily.categories?' · регионов '+daily.regionsChecked+' из '+daily.regions.length+' · поиск по категориям '+daily.categoriesSearched+' из '+Object.keys(daily.categories).length+' · с видео, включая чарты '+daily.categoriesWithVideos:'')+' · запросов '+daily.searches+' · найдено каналов '+daily.found+' · проверено историй '+daily.checked+(daily.errors?' · неполный сбор':''):'');
   $('studioList').innerHTML=channels.map(c=>`<option value="${e(c.handle||c.id)}">${e(c.title)}</option>`).join('');
 }).catch(err=>{loading=null;throw err});
 return loading;
}
function resultFor(c,exact){
 const r=exact||reports.get(c.id)||Object.values(db.results).filter(r=>r.item.anchor?.id===c.id&&r.item.format===c.format&&r.item.country===c.country&&r.item.language===c.language).sort((a,b)=>b.date.localeCompare(a.date))[0];
 if(!r||engine.status(r)==='stale')return null;
 const manual=engine.rpmEvidence(r.item,r.rivals,[],rates,Date.now(),read('nr:opportunityRpm:v1',{}));
 const numbers=[...new Map([...(r.rpm.evidence||[]),...manual.evidence].map(a=>[a.channelId,a])).values()].sort((a,b)=>a.value-b.value);
 const n=numbers.length;
 return {...r,rpm:{...r.rpm,count:n,evidence:numbers,observed:n?(numbers[Math.floor(n/2)].value+numbers[Math.floor((n-1)/2)].value)/2:null}};
}
const decision=r=>!r?'Нет свежего замера':({insufficient:'Недостаточно данных',early:'Ранний сигнал',crowded:'Перегрев',weak:'Мало растущих',cooling:'Рост замедляется',rpm_unknown:'Уточнить RPM',rpm_low:'RPM ниже порога',recommended:engine.lowCompetition(r)?'Хороший вход · мало конкурентов':'Вход возможен',stale:'Устарело'})[engine.status(r)];
const shortlist=c=>`<button data-pick="${e(c.id)}">${chosen.has(c.id)?'✓ В сравнении':'＋ Сравнить'}</button>`;
const auditButton=c=>`<button class="accent" data-audit="${e(c.id)}">Разобрать →</button>`;
function month(){
 const rows=channels.map(c=>model.monthly(c)).filter(Boolean).sort((a,b)=>b.multiple-a.multiple);
 msg.textContent='Только без ведущего в кадре. Каждый длинный выпуск за всю историю набрал от 5 000 просмотров и минимум втрое больше числа подписчиков. До 15 длинных публикаций за 30 дней. Формат оценивается по видео, возможны ошибки.';
 const predictions=c=>(c.rpmSamples||[]).filter(s=>Number.isFinite(s.value)&&model.days(new Date().toISOString(),s.date)<90&&c.videos.some(v=>v[0]===s.id));
 const qualifies=c=>c.group!=='watch'&&new Set(predictions(c).filter(s=>s.value>=engine.MIN_RPM).map(s=>s.id)).size>=2;
 const matches=(c,k)=>k==='rpm'?qualifies(c):c.group===k;
 const filters=[['rpm','RPM от $2'],['new','Новые · 3–15 видео'],['older','Есть более ранние видео'],['watch','Наблюдение · 1–2 за месяц']];
 panel.innerHTML='<div class="studioTools" id="monthTabs">'+filters.map(([k,t])=>'<button data-group="'+k+'">'+t+' ('+rows.filter(x=>matches(x,k)).length+')</button>').join('')+'</div><p id="monthNote"></p><div class="shelf" id="monthList"></div>';
 function draw(k){
  for(const b of $('monthTabs').children)b.classList.toggle('accent',b.dataset.group===k);
  $('monthNote').textContent=k==='rpm'?'На каждом из двух проверенных видео прогноз NexLev от $2 за тысячу просмотров. Это предварительный отбор каналов. Для рекомендации ниши нужны ещё два независимых конкурента с RPM от $2.':k==='watch'?'Слишком мало публикаций для вывода о стабильности.':'Сначала каналы с самым высоким результатом слабейшего ролика относительно подписчиков. Доходность и конкуренцию проверяйте отдельно.';
  $('monthList').innerHTML=rows.filter(c=>matches(c,k)).map(c=>`<article class="card">${media(c.top)}<div class="content"><h3>${ext(c.id,c.title,true)}</h3><b>${e(c.label)}</b><p>${c.monthCount} за месяц · ${c.videos.length} всего длинных<br>${c.subs.toLocaleString('ru-RU')} подписчиков</p><p>Минимум ${ext(c.weakest[0],c.weakest[2].toLocaleString('ru-RU'))} · <b>×${(Math.floor(c.multiple*100)/100).toFixed(2)}</b></p><p>RPM · ${predictions(c).length?predictions(c).map(s=>ext(s.id,money(s.value))).join(' и ')+' · прогноз NexLev':'нет свежих оценок'}</p><small>Без ведущего · ${c.checked&&c.source!=='daily'?'NexLev':'анализ видео'} · замер ${date(c.measured)}</small><div class="studioTools">${auditButton(c)}${shortlist(c)}</div></div></article>`).join('')||'Подходящих каналов в свежих замерах нет.';
 }
 $('monthTabs').onclick=ev=>{if(ev.target.dataset.group)draw(ev.target.dataset.group)};
 draw(rows.some(qualifies)?'rpm':'new');
}
function hits(){
 const now=new Date().toISOString();
 const list=channels.filter(c=>c.faceless===true&&c.hit&&!c.reference&&model.days(now,c.measured)<7).sort((a,b)=>b.top[2]-a.top[2]);
 msg.textContent='Каждое видео длиннее 3 минут набрало от 5 000 просмотров и больше числа подписчиков. Минимум три выпуска, история полная. Каналы до 25 тыс. подписчиков с видимой историей до 180 дней. Последний замер за неделю. Исключены каналы витрины и ручные примеры.';
 panel.innerHTML=`<div class="studioTools"><input id="hitSearch" placeholder="Поиск по теме или каналу" aria-label="Поиск хитов"><select id="hitLanguage" aria-label="Язык"><option value="">Все языки</option>${[...new Set(list.map(c=>c.language))].map(l=>`<option value="${e(l)}">${e(lang(l))}</option>`).join('')}</select><select id="hitOrder" aria-label="Сортировка"><option>По просмотрам</option><option>По множителю</option><option>Сначала маленькие</option></select></div><div id="hitList" class="shelf"></div>`;
 const draw=()=>{
   const q=$('hitSearch').value.toLowerCase(),l=$('hitLanguage').value;
   $('hitList').innerHTML=list.filter(c=>(!l||l===c.language)&&[c.label,c.title,c.top[1]].join(' ').toLowerCase().includes(q))
    .sort((a,b)=>[$('hitOrder').selectedIndex===0?b.top[2]-a.top[2]:0,(b.ratio||0)-(a.ratio||0),a.subs-b.subs][$('hitOrder').selectedIndex])
    .map(c=>`<article class="card">${media(c.top)}<div class="content"><b>${e(c.title)}</b> · ${num(c.subs)} подписчиков<p>${e(c.label)}<br>${e(lang(c.language))} · ${e(c.country)} · ${e(fmt(c.format))}</p><p>${c.proof.count} из ${c.proof.count} выше подписчиков · минимум ${c.proof.min.toLocaleString('ru-RU')} · ${Math.round(c.age)} дн.</p><div class="studioTools">${auditButton(c)}${shortlist(c)}</div></div></article>`).join('')||'Нет совпадений.';
 };
 for(const id of ['hitSearch','hitLanguage','hitOrder'])$(id).oninput=draw;
 draw();
}
function rivals(c,r){
 const rows=r.rivals.filter(x=>x.id!==c.id);
 const entrants=(r.reading.entrants||[]).filter(x=>x.id!==c.id);
 const up=entrants.filter(x=>x.state==='growing').length;
 const recent=entrants.filter(x=>model.days(r.date,x.firstInNiche)<=45);
 const rate=a=>a.length?a.filter(x=>x.state==='growing').length+' из '+a.length:'—';
 const samples=(r.samples||[]).flatMap(x=>x.videos).filter(v=>v[4]>180).sort((a,b)=>b[2]-a[2]).slice(0,5);
 return `<h3>${decision(r)} · ${date(r.date)}</h3><p>${e(r.item.query)} · ${e(lang(r.item.language))} / ${e(r.item.country)} · ${e(fmt(r.item.format))}. Проверено ${r.checked} из ${r.eligible}. Дополнительных поисков по конкурентам ${r.hops}. Без установленного формата ${r.uncertain?.length??0}.</p>
 ${r.partial?'<p>Неполная выдача. Оценивать вход по ней нельзя.</p>':''}
 ${stats([[r.reading.score??'—','индекс из 100'],[rows.length,'прямых конкурентов'],[up,'растут'],[entrants.length-up,'буксуют'],[r.weeklyPressure??'—','за неделю'],[money(r.rpm.observed),'RPM по '+r.rpm.count+' каналам']])}
 <p>Растут среди вошедших за 45 дней — ${rate(recent)}. Среди остальных новичков — ${rate(entrants.filter(x=>!recent.includes(x)))}. Похожих заголовков у ${r.cloneChannels} каналов. ${engine.smallMarket(r)?'Малая выборка. Для общего индекса нужно пять новичков.':e(r.reading.reason)}</p>
 ${rows.length?grid(['Конкурент','Первые видео в теме','Медиана','Динамика'],rows.map(x=>{const a=entrants.find(v=>v.id===x.id);return [ext(x.id,x.title,true),a?date(a.firstInNiche):'—',num(a?.ordinary),a?a.state==='growing'?'Растёт':'Буксует':'Мало данных / вне группы']})):''}
 ${samples.length?'<h3>Лучшие найденные видео соперников</h3><div class="films">'+samples.map(media).join('')+'</div>':''}`;
}
function groups(c){
 const alt=model.alternatives(c,channels);
 if(!alt.length)return '<p>По поднише не нашлось близких групп в каталоге. Проверьте YouTube ниже.</p>';
 return '<h3>Смежные рынки и форматы</h3><p>Предварительное сравнение по описаниям подниш и названиям. Разные страны и форматы считаются отдельно. Это выборка каталога, сдвинутая в сторону успешных каналов.</p>'+grid(['Рынок и формат','Растут','Буксуют','До 45 дней растут','Раньше растут','За неделю','Хиты 100 тыс.+','Фаза'],alt.map(g=>{
   const a=g.list[0];return [`<button data-audit="${e(a.id)}">${e(lang(a.language))} / ${e(a.country)} · ${e(fmt(a.format))}</button>`,g.up+' / '+g.n,g.n-g.up,g.newUp+' / '+g.fresh,g.oldUp+' / '+g.older,g.week,g.hits,g.phase]}))+
   alt.map(g=>`<details><summary>${e(g.key)} · ${g.list.length} каналов</summary>${grid(['Канал','Подписчики','Возраст','Медиана','Состояние','Замер'],g.list.map(v=>[ext(v.id,v.title,true),num(v.subs),Number.isFinite(v.age)?Math.round(v.age)+' дн.':'—',num(v.typical),({up:'Растёт',down:'Буксует',unknown:'Не определено'})[v.state],date(v.measured)]))}</details>`).join('');
}

function marketTable(item){
 const peers=item.sample.map(x=>[x,lookup.get(x.id)]);
 const strong=peers.filter(([x,c])=>c?.proof&&c.subs!=null&&c.mature.filter(v=>v[2]>=Math.max(1000,2*c.subs)).length>=3);
 return '<h3>Кто ещё снимает про «'+e(item.query)+'»</h3><p>В каталоге '+peers.length+' каналов. У '+strong.length+' из них за 7–30 дней есть минимум три сильных видео по каналу в целом. Количество найденных каналов не равно размеру рынка.</p>'+
 grid(['Канал','Совпадений','Лучшее по теме','Медиана канала','Серийный результат',''],peers.map(([x,c])=>[ext(x.id,x.title,true),x.titles,ext(x.videoId,num(x.views)),num(c?.typical),!c||c.subs==null||c.mature.length<3?'Мало данных':strong.some(([a])=>a.id===x.id)?'Да':'Нет',c?auditButton(c):'']));
}
let selected;
function audit(c,item){
 current=c;selected=item;
 const r=item?(db.results[item.id]?resultFor(c,db.results[item.id]):null):resultFor(c);
 const angles=model.angles(c),vs=c.videos.slice(0,10),mature=vs.filter(v=>model.days(c.measured,v[3])>=7);
 const q=item?.query||r?.item.query||angles[0]?.phrase||model.terms(vs[0]?.[1]).slice(0,4).join(' ');
 const weakest=c.videos.slice().sort((a,b)=>a[2]-b[2])[0];
 const ranked=mature.slice().sort((a,b)=>b[2]-a[2]);
 const serial=mature.filter(v=>v[2]>=Math.max(1000,2*c.subs)).length;
 const options=(xs,v)=>xs.map(([k,t])=>`<option value="${e(k)}" ${v===k?'selected':''}>${e(t)}</option>`).join('');
 const market=Object.entries(markets).flatMap(([l,cs])=>cs.map(a=>[l+'|'+a,lang(l)+' / '+a]));
 const trend=angles.find(a=>a.phrase!==angles[0]?.phrase);
 const reason=!c.proof?"Канал не прошёл строгий отбор или история неполная.":mature.length<3||c.subs==null?'Пока рано судить о повторяемости.':serial>=3?'Успех повторяется у этого автора. Проверьте, получается ли у других.':'Сильных выпусков мало. Не переносите результат лучшего ролика на всю нишу.';
 msg.textContent='Длинные видео • '+date(c.measured)+' • '+lang(c.language)+' / '+(c.country||'—')+' • '+fmt(c.format);
 $('channelUrl').value=c.handle||c.id;
 panel.innerHTML=`<h2>${e(item?.label||c.label||c.title)}</h2>${ext(c.id,c.title,true)} ${shortlist(c)}
 ${stats([[num(c.subs),'подписчиков'],[c.recent.length,'видео за 30 дней'],[num(c.typical),'медиана за 7–30 дней'],[num(c.top?.[2]),'лучший за месяц'],[c.subs!=null?serial+' / '+mature.length:'—','от 1 тыс. и ≥2× подписчиков'],[c.known?date(c.first):'Неполная история','первый выпуск']])}
 ${weakest?'<p><b>Самый слабый за всю доступную историю</b> · '+ext(weakest[0],weakest[1])+' · '+weakest[2].toLocaleString('ru-RU')+' просмотров при '+(c.subs?.toLocaleString('ru-RU')??'неизвестном числе')+' подписчиков.</p>':''}
 <p>${reason} Для сравнения взяты последние десять длинных видео, выпуски моложе недели исключены из проверки повторяемости.</p>
 ${item?.sample?.length?marketTable(item):''}
 ${r?rivals(c,r):'<p>Отдельного замера YouTube нет. По одной выборке каталога нельзя оценить число конкурентов или RPM.</p>'}
 <h3>Сильные и слабые выпуски</h3><div class="films">${[...new Set([ranked[0],ranked[1],ranked.at(-1)].filter(Boolean))].map(media).join('')||'Нет выпусков старше недели.'}</div>
 <details open><summary>Последние ${vs.length} видео • просмотры на дату замера</summary>
 ${grid(['Ролик','Дата','Минут','Просмотры','К подписчикам','В среднем за час¹'],vs.map(v=>[ext(v[0],v[1]),date(v[3]),(v[4]/60).toFixed(1),num(v[2]),c.subs?'×'+(v[2]/c.subs).toFixed(1):'—',model.days(c.measured,v[3])>=1?(v[2]/(24*model.days(c.measured,v[3]))).toFixed(1):'—']))}
 <small>¹ Приблизительно за весь срок с даты публикации. Текущая скорость неизвестна.</small></details>
 <h3>Подтемы внутри канала</h3>${angles.length?grid(['Сочетание слов','Роликов','Медиана','Лучший пример'],angles.map(a=>[e(a.phrase),a.vs.length,num(a.median),ext(a.vs[0][0],a.vs[0][1])])):'Нет повторяющихся словосочетаний в последних 15 названиях.'}
 ${groups(c)}
 <h3>План проверки</h3><p>${r&&engine.status(r)==='recommended'?'Тестовая серия допустима по текущим замерам.':'До запуска серии проверьте, растут ли хотя бы два независимых новичка и есть ли две оценки RPM от $2.'} ${trend?`Сравните «${e(angles[0].phrase)}» с «${e(angles[1]?.phrase||q)}» на роликах одинакового возраста.`:''}</p>
 <p>${ranked[0]?`Разберите обещание в «${e(ranked[0][1])}». ${ranked.length>1?`Сравните со слабым «${e(ranked.at(-1)[1])}».`:''} Для первого теста смените объект истории, для второго — ракурс. Через 7 дней сопоставьте показы, CTR и удержание со своей медианой в Studio.`:''}</p>
 <h3>Новый замер конкурентов на YouTube</h3><form id="probeStudio" class="studioTools"><input id="pq" required aria-label="Запрос" value="${e(q)}"><select id="pm" required aria-label="Рынок"><option value="">Выберите рынок</option>${options(market,c.language+'|'+c.country)}</select><select id="pf" required aria-label="Формат"><option value="">Выберите формат</option>${options(Object.entries(styles).filter(([k])=>k!=='talking_head'),c.format)}</select><button class="accent">Искать конкурентов</button></form>
 <p id="probeInfo" role="status">Нужен ключ YouTube в настройках выше. Расходуется квота API.</p>
 <a target="_blank" rel="noopener" href="https://trends.google.com/trends/explore?gprop=youtube&date=today%203-m&geo=${encodeURIComponent(c.country||'')}&q=${encodeURIComponent(q)}">Проверить спрос в Google Trends за 90 дней ↗</a>`;
 $('probeStudio').onsubmit=async ev=>{
  ev.preventDefault();
  if(!key())return needKey();
  const [language,country]=$('pm').value.split('|'),format=$('pf').value,query=$('pq').value.trim();
  const base=engine.custom(query,{language,country,format});if(!base)return;
  const info=$('probeInfo'),btn=ev.target.querySelector('button');btn.disabled=true;
  const request={...base,niche:c.niche||'custom',source:'tube',anchor:{id:c.id},queries:query===q&&language===c.language&&item?item.queries:[query]};
  try{
   const result=await engine.measure(request,{key:key(),markets,rates,channels:channels.map(x=>({...x,production_style:x.format,verified:true}))},s=>info.textContent=s);
   reports.set(c.id,result);
   if(info.isConnected){audit(c);panel.scrollIntoView()}
  }catch{info.textContent='Не удалось завершить поиск. Проверьте ключ и квоту YouTube.'}finally{btn.disabled=false}
 };
}
function compare(){
 const list=[...chosen].map(id=>lookup.get(id)).filter(Boolean);
 msg.textContent='Добавляйте каналы из ленты или анализа. Сравнение сохраняется в этом браузере.';
 panel.innerHTML=(list.length?grid(['Канал','Подниша','Рынок','Медиана','Конкуренты','RPM','Решение',''],list.map(c=>{
 const r=resultFor(c);return [`<button data-audit="${e(c.id)}">${e(c.title)}</button>`,e(c.label),e(c.country),num(c.typical),r?.rivals.length??'—',money(r?.rpm.observed),decision(r),shortlist(c)]
 })):'<button data-hits>Выбрать каналы из ленты →</button>')+
 '<h3>Экономика длинных видео</h3><p>Сценарий на месяц. Доход до налогов, без учёта старых публикаций.</p><div class="studioTools">'+['Роликов','Просмотров на выпуск','RPM, $','Расход на выпуск, $','Цель выручки, $'].map((l,i)=>`<label>${l}<input id="cost${i}" type=number min=0 step=any value="${[12,list[0]?.typical??8000,engine.MIN_RPM,3.75,1000][i]}"></label>`).join('')+'</div><div id="economy"></div>';
 const calc=()=>{const [n,v,r,b,g]=Array.from({length:5},(_,i)=>Math.max(0,+$('cost'+i).value));const income=n*v*r/1000;
 $('economy').innerHTML=stats([[money(income),'выручка'],[money(n*b),'расходы'],[money(income-n*b),'остаток'],[v*r?Math.ceil(g*1000/(v*r)):'—','выпусков для цели']])};
 for(let i=0;i<5;i++)$('cost'+i).oninput=calc;calc();
}
function needKey(){
 $('credentials').open=true;$('studioKey').focus();
 msg.textContent='Для запроса к YouTube введите ключ. Каталог доступен без ключа.';
}
async function openChannel(ref,item){
 const norm=s=>String(s||'').trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\/(channel\/)?/i,'').split(/[/?#]/)[0].toLowerCase();
 let c=lookup.get(ref)||channels.find(x=>norm(x.handle)===norm(ref)&&x.handle||x.id.toLowerCase()===norm(ref)||x.title.toLowerCase()===ref.toLowerCase());
 if(!c){
  $('channelUrl').value=ref;if(!key())return needKey();
  const ticket=++version;
  msg.textContent='Получаю выпуски канала…';
  try{
   const x=await window.NR_LIVE.inspectChannel({key:key(),reference:ref});
   if(version!==ticket)return;
   const vs=x.videos.filter(v=>v.duration_sec>180&&v.views_available!==false&&!v.made_for_kids);
   const ls=vs.map(v=>(v.audio_language||v.text_language||'').split('-')[0]).filter(Boolean);
   c=model.summarize({...x,proof:window.NR_CATALOGUE_TOOLS.seriesProof(x),language:ls.sort((a,b)=>ls.filter(w=>w===b).length-ls.filter(w=>w===a).length)[0],format:x.production_style,first:x.first_public_at,known:!x.history_limited,measured:x.updated_at||new Date().toISOString(),label:x.title,videos:vs.map(v=>[v.id,v.title_original||v.title,v.views,v.published_at,v.duration_sec])});
   lookup.set(c.id,c);
  }catch{msg.textContent='Не удалось загрузить канал. Проверьте адрес, ключ и квоту.';return}
 }
 audit(c,item);$('studioTitle').scrollIntoView();
}
async function show(next,ref,item){
 const ticket=++version;mode=next;
 for(const id of ['discover','referenceFeed'])$(id).hidden=true;
 $('studio').hidden=false;$('lookup').hidden=next!=='audit';
 $('studioTitle').textContent=label[next];msg.textContent='Загружаю данные…';panel.innerHTML='';
 for(const b of document.querySelectorAll('#mode button')){const on=b.dataset.studio===next;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))}
 history.replaceState(null,'','#'+next);
 try{await load()}catch{msg.textContent='Не удалось загрузить индекс. Обновите страницу.';return}
 if(ticket!==version)return;
 if(next==='month')return month();
 if(next==='hits')return hits();
 if(next==='compare')return compare();
 if(ref)return openChannel(ref,item);
 if(current)return audit(current,selected);
 msg.textContent='Выберите найденный канал или вставьте ссылку.';
 panel.innerHTML=channels.filter(c=>c.faceless===true&&c.hit&&!c.reference&&model.days(new Date().toISOString(),c.measured)<7).slice(0,8).map(c=>`<p>${auditButton(c)} ${e(c.title)} · ${e(c.label)}</p>`).join('');
}
window.openRadarChannel=(id,item)=>show('audit',id,item);
$('lookup').onsubmit=ev=>{ev.preventDefault();show('audit',$('channelUrl').value.trim())};
panel.onclick=ev=>{
 const b=ev.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-hits'))return show('hits');
 if(b.dataset.audit)return show('audit',b.dataset.audit);
 const id=b.dataset.pick;if(!id)return;
 chosen.has(id)?chosen.delete(id):chosen.add(id);
 try{localStorage.setItem('radar:shortlist',JSON.stringify([...chosen]))}catch{}
 if(mode==='compare')compare();else b.textContent=chosen.has(id)?'✓ В сравнении':'＋ Сравнить';
};
for(const b of document.querySelectorAll('[data-studio]'))b.onclick=()=>show(b.dataset.studio);
for(const id of ['discoverMode','feedMode'])$(id).addEventListener('click',()=>{version++;history.replaceState(null,'',location.pathname+location.search+(id==='discoverMode'?'#discover':'#feed'))});
$('reload').addEventListener('click',()=>{if(!$('studio').hidden){const u=new URL(location.href);u.searchParams.set('refresh',Date.now());location.replace(u.href)}});
if(Object.hasOwn(label,location.hash.slice(1)))show(location.hash.slice(1));
else if(!location.hash)show('month');
else if(location.hash==='#feed')$('feedMode').click();
})();

