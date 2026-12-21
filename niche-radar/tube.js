(() => {
const $=s=>document.querySelector(s), day=86400000, now=Date.now();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>n==null?'—':new Intl.NumberFormat('ru',{notation:'compact',maximumFractionDigits:1}).format(n);
const date=d=>Number.isFinite(typeof d==='number'?d:Date.parse(d))?new Date(d).toLocaleDateString('ru-RU'):'неизвестно';
const languages={en:'Английский',es:'Испанский',pt:'Португальский',fr:'Французский',de:'Немецкий',it:'Итальянский',ru:'Русский'};
const styles={stock_footage:'Стоковые видео',photos_stock:'Фото и стоки',maps_graphics:'Карты и графика',stickman:'Стикмены','2d_animation':'2D-анимация','3d_animation':'3D-анимация',ai_video:'ИИ-видео',ai_images:'ИИ-изображения',ai_illustrations:'ИИ-иллюстрации',illustrations:'Иллюстрации',screencast_slides:'Слайды и скринкаст',talking_head:'Ведущий в кадре',highlights:'Нарезки',code_generated:'Генерация кодом'};
const read=k=>{try{return new Set(JSON.parse(localStorage.getItem('tube:'+k)||'[]'))}catch{return new Set()}};
const saved=read('saved'),liked=read('liked');let rows=[],tab='all',limit=24,loaded;
const median=a=>{a.sort((x,y)=>x-y);return a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null};
function build(channels){
 return channels.flatMap(c=>{
  const unique=[...new Map((c.videos||[]).filter(v=>/^[\w-]{11}$/.test(v.id)&&v.duration_sec>180&&!v.kids&&v.views_available!==false&&Number.isFinite(v.views)&&Date.parse(v.published_at)<=now).map(v=>[v.id,v])).values()];
  return unique.map(v=>{
   const peers=unique.filter(x=>x.id!==v.id&&now-Date.parse(x.published_at)>=7*day);
   const base=peers.length>=3?median(peers.map(x=>x.views)):null;
   const age=(now-Date.parse(v.published_at))/day;
   const born=Date.parse(c.first_video_at);
   const young=Number.isFinite(born)&&born<=now&&now-born<=180*day;
   return {c,v,age,young,baseline:base,peers:peers.length,ratio:base>0?v.views/base:null,velocity:v.views/Math.max(1,age)};
  })
 }).filter(r=>r.v.duration_sec>180)
}
const ageText=r=>r.age<1?'сегодня':Math.floor(r.age)+' дн. назад';
function opts(id,values,names){const select=$(id),prev=select.value;select.replaceChildren(new Option(select.options[0].text,''),...[...new Set(values.filter(Boolean))].sort().map(v=>new Option(names(v),v)));select.value=prev}
const val=id=>$(id).value;const nval=id=>Number(val(id))||0;
function plural(n,a,b,c){return n%10===1&&n%100!==11?a:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?b:c}
function filtered(){
 const q=val('#q').toLowerCase().trim().split(/\s+/).filter(Boolean);
 let list=rows.filter(r=>{
  const {c,v}=r;
  return (tab!=='saved'||saved.has(v.id))&&(tab!=='liked'||liked.has(v.id))&&(tab!=='hits'||r.ratio>=3)&&(tab!=='new'||r.young)&&
   r.age<=Number(val('#days'))&&v.views>=nval('#minViews')&&(!val('#maxSubs')||(c.subs!=null&&c.subs<=nval('#maxSubs')))&&
   (!val('#minRatio')||(r.ratio!=null&&r.ratio>=nval('#minRatio')))&&v.duration_sec>=Math.max(3,nval('#minLength'))*60&&
   (!val('#lang')||c.language===val('#lang'))&&(!val('#style')||c.style===val('#style'))&&(!val('#niche')||(c.niche_ru||c.niche)===val('#niche'))&&
   (!val('#ai')||c.uses_ai_mode===val('#ai'))&&
   (!val('#faceless')||(val('#faceless')==='yes'?Boolean(c.style&&c.style!=='talking_head'):!c.style))&&
   (!val('#rpm')||(Number.isFinite(c.rpm)&&c.rpm>=nval('#rpm')&&(val('#rpmSource')==='all'||['nexlev','youtube_analytics'].includes(c.rpm_source))))&&
   q.every(t=>[v.title,c.title,c.subniche_ru,c.niche_ru].join(' ').toLowerCase().includes(t));
 });
 const order=val('#sort');
 list.sort((a,b)=>order==='views'?b.v.views-a.v.views:order==='date'?a.age-b.age:order==='small'?(a.c.subs??Infinity)-(b.c.subs??Infinity):order==='velocity'?b.velocity-a.velocity:(b.ratio??-1)-(a.ratio??-1)||b.v.views-a.v.views);
 return list;
}
function render(){
 const list=filtered();$('#savedCount').textContent=saved.size;
 $('#count').textContent=list.length.toLocaleString('ru-RU')+' '+plural(list.length,'ролик','ролика','роликов')+' · '+new Set(list.map(r=>r.c.id)).size+' '+plural(new Set(list.map(r=>r.c.id)).size,'канал','канала','каналов');
 $('#grid').innerHTML=list.slice(0,limit).map(r=>{
  const {c,v}=r,score=r.ratio!=null?'×'+r.ratio.toFixed(1):r.young&&v.views>=100000?'Первый сигнал':'Без множителя';
  return '<article class="card"><button class="preview" data-detail="'+v.id+'" aria-label="Разобрать '+esc(v.title)+'"><img loading="lazy" src="https://i.ytimg.com/vi/'+v.id+'/hqdefault.jpg" alt="'+esc(v.title)+'"><span class="score">'+score+'</span><span class="duration">'+Math.floor(v.duration_sec/60)+':'+String(v.duration_sec%60).padStart(2,'0')+'</span></button><div class="content"><h2 title="'+esc(v.title)+'">'+esc(v.title)+'</h2><div class="channel"><b>'+esc(c.title)+'</b><span>'+num(c.subs)+' подписчиков</span></div><div class="views"><strong>'+num(v.views)+'</strong> просмотров · '+ageText(r)+'</div><div class="tags"><span class="tag">'+esc(languages[c.language]||c.language||'Язык неизвестен')+'</span><span class="tag">'+esc(styles[c.style]||'Формат неизвестен')+'</span>'+(r.young?'<span class="tag">Молодой канал</span>':'')+'</div><div class="actions"><button class="inspect" data-detail="'+v.id+'">Разобрать сигнал ↗</button><button data-save="'+v.id+'" aria-label="Сохранить ролик" aria-pressed="'+saved.has(v.id)+'" class="'+(saved.has(v.id)?'on':'')+'">'+(saved.has(v.id)?'★':'☆')+'</button><button data-like="'+v.id+'" aria-label="Нравится" aria-pressed="'+liked.has(v.id)+'" class="'+(liked.has(v.id)?'on':'')+'">♡</button></div></div></article>'
 }).join('');
 $('#empty').hidden=!!list.length;$('#more').hidden=list.length<=limit;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
}
function detail(id){
 const r=rows.find(r=>r.v.id===id);if(!r)return;
 const {v,c}=r;
 const supported={en:['US','GB','CA','AU','NZ','IE'],es:['ES'],pt:['PT'],fr:['FR','CA','BE','CH','LU'],de:['DE','AT','CH'],it:['IT','CH'],nl:['NL','BE'],da:['DK'],fi:['FI'],no:['NO'],sv:['SE'],ja:['JP'],ko:['KR']};
 const params=new URLSearchParams({niche:'custom',query:v.title.split(/\s+/).slice(0,8).join(' '),language:c.language||'',country:supported[c.language]?.includes(c.country)?c.country:'',minSeconds:180,format:c.style||''});
 if(!c.niche)params.set('query',v.title.split(/\s+/).slice(0,8).join(' '));
 const knownRpm=['nexlev','youtube_analytics'].includes(c.rpm_source);
 $('#detailBody').innerHTML='<img src="https://i.ytimg.com/vi/'+v.id+'/hqdefault.jpg" alt=""><h2>'+esc(v.title)+'</h2><a href="https://youtube.com/channel/'+c.id+'" target="_blank" rel="noopener">'+esc(c.title)+' ↗</a><div class="detail-grid"><div><strong>'+num(v.views)+'</strong><small>просмотров</small></div><div><strong>'+num(c.subs)+'</strong><small>подписчиков</small></div><div><strong>'+(r.ratio==null?'—':'×'+r.ratio.toFixed(1))+'</strong><small>к медиане других роликов</small></div></div><p>'+(r.baseline>0?'Медиана '+r.peers+' других роликов — '+num(r.baseline)+' просмотров.':'Недостаточно других роликов для устойчивого множителя.')+' Публикация '+date(v.published_at)+'. Данные '+date(c.updated_at)+'.</p><p>Подниша — '+esc(c.subniche_ru||c.niche_ru||'требуется определение')+'. Формат — '+esc(styles[c.style]||'не определён')+'.</p><p>RPM канала — '+(Number.isFinite(c.rpm)?'$'+c.rpm.toFixed(2)+(knownRpm?' · оценка '+esc(c.rpm_source):' · справочный ориентир, не замер'):'неизвестен')+'.</p><p>Высокие просмотры одного ролика показывают интерес к теме. Проверьте свежие результаты нескольких сопоставимых новичков перед запуском.</p><a class="primary" href="https://youtube.com/watch?v='+v.id+'" target="_blank" rel="noopener">Смотреть на YouTube ↗</a><a class="primary" href="./'+(supported[c.language]?'#report?'+esc(params.toString()):'#topic')+'">Проверить поднишу ↗</a>';
 $('#detail').showModal()
}
async function load(){
 $('#reload').disabled=true;$('#count').textContent='Загружаю свежий файл…';
 try{
 const res=await fetch('data/tube.json',{cache:'no-store'});if(!res.ok)throw Error();
 loaded=await res.json();rows=build(loaded.channels.filter(c=>window.NR_CATALOGUE_TOOLS.seriesProof(c)));
 $('#coverage').textContent=new Set(rows.map(r=>r.c.id)).size+' / '+loaded.source.ids.length+' каналов · '+rows.length.toLocaleString('ru-RU')+' длинных видео';
 const dates=loaded.channels.map(c=>Date.parse(c.updated_at)).filter(Number.isFinite);
 $('#date').textContent='Последний замер '+date(Math.max(...dates))+' · база «Разгона» от '+date(loaded.source.observed);
 $('#notice').textContent=loaded.missing.length||loaded.failures.length?'Данные части каналов ещё не обновились. Недоступных каналов — '+loaded.missing.length+', ошибок обновления — '+loaded.failures.length+'.':'';
 opts('#lang',loaded.channels.map(c=>c.language),v=>languages[v]||v);opts('#style',loaded.channels.map(c=>c.style),v=>styles[v]||v);opts('#niche',loaded.channels.map(c=>c.niche_ru||c.niche),v=>v);render()
 }catch{$('#count').textContent='Не удалось загрузить ленту. Нажмите «Обновить ленту».'}finally{$('#reload').disabled=false}
}
$('#reload').onclick=load;
$('#filtersBtn').onclick=()=>{$('#filters').hidden=!$('#filters').hidden;$('#filtersBtn').setAttribute('aria-expanded',!$('#filters').hidden)};
$('#filters').onsubmit=e=>e.preventDefault();
for(const el of document.querySelectorAll('#referenceFeed input,#referenceFeed select'))el.addEventListener('input',()=>{limit=24;render()});
$('#more').onclick=()=>{limit+=24;render()};
$('#close').onclick=()=>$('#detail').close();
$('#tabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;limit=24;render()}};
$('#reset').onclick=()=>{$('#filters').reset();$('#q').value='';tab='all';limit=24;render()};
document.querySelector('#referenceFeed .quick').onclick=e=>{const p=e.target.dataset.preset;if(!p)return;$('#filters').reset();tab='all';
 if(p==='week')$('#days').value='7';if(p==='small')$('#maxSubs').value='10000';if(p==='hits')$('#minRatio').value='3';if(p==='rpm')$('#rpm').value='4';limit=24;render()};
$('#grid').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.detail)return detail(b.dataset.detail);
 const kind=b.dataset.save?'saved':'liked',set=kind==='saved'?saved:liked,id=b.dataset.save||b.dataset.like;
 if(!id)return;set.has(id)?set.delete(id):set.add(id);
 try{localStorage.setItem('tube:'+kind,JSON.stringify([...set]))}catch{$('#toast').textContent='Браузер не разрешил сохранить выбор.';$('#toast').className='show';setTimeout(()=>$('#toast').className='',3500)}render()};
window.TUBE={build,filtered,styles,languages,esc,num,date};load();
})();
