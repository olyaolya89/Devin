(()=>{
const day=86400000, t=window.NR_CATALOGUE_TOOLS;
const days=(a,b)=>(Date.parse(a)-Date.parse(b))/day;
const center=xs=>{const a=xs.slice().sort((x,y)=>x-y);return a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null};
const noise=new Set('the this that there here have has how why what who when where will can did are was were your with you they his her about into for from and but all just never before after these those every most part full explained story stories finally getting deserve episode documentary video one our their without only not more its now like out than ever another life things nobody know told dont always first best worst happened actually really people world secret truth und die das ein eine der für mit von aus wie auf den sich por los las una que con del para como les des une pour dans для про как или обзор разбор история истории документальные видео факты советы'.split(' '));
const terms=s=>t.words(s||'').filter(x=>x.length>=3&&!noise.has(x)&&!/^(\d+)$/.test(x));
const roots=s=>new Set(terms(s).map(x=>/^[а-я]{6,}$/i.test(x)?x.slice(0,-2):x));
function summarize(c){
  const valid=new Map(c.videos.filter(v=>v[4]>180&&v[0]&&Number.isFinite(v[2])&&v[2]>=0&&days(c.measured,v[3])>=0).map(v=>[v[0],v]));
  const videos=[...valid.values()].sort((a,b)=>b[3].localeCompare(a[3]));
  const recent=videos.filter(v=>days(c.measured,v[3])<=30);
  const mature=recent.filter(v=>days(c.measured,v[3])>=7);
  const typical=mature.length>=3?center(mature.map(v=>v[2])):null;
  const age=c.known?days(c.measured,c.first?.slice(0,10)):NaN;
  const young=age>=0&&age<=180;
  const proof=c.proof&&c.proof.count===videos.length&&videos.length>=3&&videos.every(v=>v[2]>=5000&&v[2]>c.subs)&&Number.isFinite(c.subs);
  const state=!young||!recent.length||typical==null||!Number.isFinite(c.subs)?'unknown':
    proof&&typical>=Math.max(1000,2*c.subs)?'up':'down';
  const pairs=new Map();
  for(const v of videos.slice(0,15)){
    const tokens=terms(v[1]);
    for(const pair of new Set(tokens.slice(1).map((w,j)=>tokens[j]+' '+w)))pairs.set(pair,1+(pairs.get(pair)||0));
  }
  const phrases=[...pairs].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).map(([p])=>p).slice(0,8);
  const top=recent.slice().sort((a,b)=>b[2]-a[2])[0];
  const peers=videos.filter(v=>v!==top&&days(c.measured,v[3])>=7);
  const baseline=peers.length>=3?center(peers.map(v=>v[2])):null;
  const ratio=baseline>0&&top?top[2]/baseline:null;
  const hit=Boolean(proof&&young&&top&&c.subs<=25000);
  return {...c,videos,recent,mature,typical,age,young,state,phrases,top,ratio,hit,roots:roots(c.label)};
}
function overlap(a,b){return [...a].filter(x=>b.has(x)).length}
function related(a,b){
  if(a.id===b.id||!a.niche||a.niche!==b.niche)return false;
  const n=overlap(a.roots,b.roots);
  return (n>=2&&n>=Math.max(a.roots.size,b.roots.size)*0.55)||
    (a.language===b.language&&a.phrases.some(x=>b.phrases.includes(x))&&n>=1);
}
function cohort(rows){
  const list=[...new Map(rows.map(c=>[c.id,c])).values()];
  const measured=list.filter(c=>c.state!=='unknown');
  const fresh=measured.filter(c=>c.age<=45),older=measured.filter(c=>c.age>45);
  const up=a=>a.filter(c=>c.state==='up').length;
  const week=list.filter(c=>c.young&&c.age<=7).length;
  const videos=measured.flatMap(c=>c.recent);
  const phase=week>5?'Резкий приток':measured.length<3?'Мало наблюдений':
    fresh.length>=2&&older.length>=2&&up(fresh)/fresh.length<up(older)/older.length-0.25?'Рост замедляется':
    up(measured)/measured.length<0.4?'Большинство буксует':up(fresh)>=2&&up(measured)/measured.length>=0.6?'Растут новички':'Смешанный результат';
  return {list,n:measured.length,up:up(measured),fresh:fresh.length,newUp:up(fresh),week,phase,
    older:older.length,oldUp:up(older),hits:videos.filter(v=>v[2]>=100000).length,
    length:center(videos.map(v=>v[4])),best:Math.max(0,...videos.map(v=>v[2]))};
}
function alternatives(anchor,rows){
 const groups=new Map();
 for(const c of rows){
   if(!related(anchor,c)||!c.country||!c.language||!c.format||!c.recent.length)continue;
   const key=[c.language,c.country,c.format].join('|');
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(c);
 }
 return [...groups].map(([key,list])=>({key,...cohort(list)})).sort((a,b)=>b.newUp-a.newUp||b.up-a.up||a.week-b.week);
}
function angles(c){
 const docs=c.videos.slice(0,15);
 const ranked=c.phrases.map(phrase=>{
   const vs=docs.filter(v=>terms(v[1]).join(' ').includes(phrase)).sort((a,b)=>b[2]-a[2]);
   return {phrase,vs,median:center(vs.map(v=>v[2]))};
 }).filter(x=>x.vs.length>=2).sort((a,b)=>b.median-a.median);
 const seen=new Set();
 return ranked.filter(x=>{const key=x.vs.map(v=>v[0]).sort().join();if(seen.has(key))return false;seen.add(key);return true}).slice(0,4);
}
function monthly(c,now=new Date().toISOString()){
 const age=days(now,c.measured);
 if(c.faceless!==true||c.reference||!c.known||!(c.subs>0)||!(age>=0&&age<7)||
    (c.checked&&!(days(now,c.checked)<30)))return null;
 const vs=c.videos;
 if(!vs.length||(!c.checked&&!c.proof)||vs.some(v=>!Number.isFinite(v[2])||v[2]<Math.max(5000,3*c.subs)||v[4]<=180))return null;
 const recent=vs.filter(v=>days(now,v[3])>=0&&days(now,v[3])<=30);
 if(!recent.length||recent.length>15)return null;
 const weakest=vs.reduce((a,b)=>a[2]<b[2]?a:b);
 return {...c,weakest,monthCount:recent.length,multiple:weakest[2]/c.subs,
  top:recent.slice().sort((a,b)=>b[2]-a[2])[0],group:recent.length<3?'watch':recent.length===vs.length?'new':'older'};
}
window.RadarStudio={monthly,summarize,related,cohort,alternatives,angles,terms,days};
})();
