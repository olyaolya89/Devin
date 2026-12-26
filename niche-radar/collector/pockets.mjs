// Discover recurring concepts across publishers, including low-view channels.
// Catalogue evidence selects searches only. It never certifies market conditions.
const DAY=86400000;
const ignored=new Set(('make could trick idiots over look took back won believe hiding something saw millions incredible vraie raison cada rango ignores absolute konnte vie chaque filmed married hat gerade schockiert alle jetzt wird wie ist dem einen nach dann sich nicht eine buying cheap then moments caught camera here happens watch see makes suddenly finally the this that there here have has how why what who when where will can did are was were your with you they his her about into for from and but all just never before after these those every most part full explained story stories finally getting deserve episode documentary video one our their without only not more its now like out than ever another life things nobody know told dont dont always first best worst happened actually really people world secret truth und die das ein eine der für mit von aus wie auf den sich por los las una que con del para como les des une pour dans').split(' '));
function median(values){
  const a=values.sort((x,y)=>x-y);
  return a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null;
}
export function mineTopics(channels,excluded,markets,tools,model,rates,now){
  const index=new Map(), seen=new Set(), frequencies=new Map();
  for(const c of channels){
    const lang=tools.channelLanguage(c), niche=tools.nicheFor(c);
    const measured=Date.parse(c.updated_at);
    if(!c.id||seen.has(c.id)||excluded.has(c.id)||c.labeled_role||!c.verified||!tools.topicConfirmed(c)||
       c.notes_source!=='gemini+video'||!c.production_style||c.production_style==='talking_head'||c.made_for_kids||
       !tools.allowedMarket(markets,lang,c.country)||!(measured<=now&&now-measured<30*DAY))continue;
    seen.add(c.id);
    const scope=[lang,c.country,c.production_style,niche].join('|');
    const vids=new Map();
    for(const v of c.videos||[]){
      const title=v.title_original||v.title,time=Date.parse(v.published_at);
      if(!v.id||!title||v.duration_sec<=180||v.kids||v.made_for_kids||v.views_available===false||
        !Number.isFinite(v.views)||!(time<=now&&now-time<=60*DAY))continue;
      vids.set(v.id,{...v,title,time});
    }
    const pairs=new Map();
    for(const v of vids.values()){
      const words=tools.words(v.title);
      const age=words.join(' ').match(/(?:women|men|seniors) (?:over|after) (?:40|50|60|70|80)\b/);
      if(age){
        if(!pairs.has(age[0]))pairs.set(age[0],new Map());
        pairs.get(age[0]).set(v.id,v);
      }
      const terms=words.filter(w=>w.length>=3&&!ignored.has(w)&&!(/^\d+$/).test(w)).slice(0,14);
      for(let j=1;j<terms.length;j++){
        if(terms[j]===terms[j-1])continue;
        if(!words.some((w,k)=>w===terms[j-1]&&words[k+1]===terms[j]) &&
           !words.some((w,k)=>w===terms[j-1]&&['with','of','and','in','on','for','the','to'].includes(words[k+1])&&words[k+2]===terms[j]))continue;
        const phrase=terms[j-1]+' '+terms[j];
        if(!pairs.has(phrase))pairs.set(phrase,new Map());
        pairs.get(phrase).set(v.id,v);
      }
    }
    for(const [phrase,matches] of pairs){
      frequencies.set(phrase,1+(frequencies.get(phrase)||0));
      const key=scope+'|'+phrase;
      if(!index.has(key))index.set(key,[]);
      const videos=[...matches.values()].sort((a,b)=>b.views-a.views);
      const mature=videos.filter(v=>measured-v.time>=7*DAY&&measured-v.time<=45*DAY);
      const ordinary=median(mature.map(v=>v.views));
      const top=videos[0];
      const strong=!!tools.seriesProof(c)&&now-measured<7*DAY&&c.is_faceless!==false&&c.subs!=null&&c.subs<=25000&&Date.parse(c.first_video_at)>=now-180*DAY&&
        ((mature.length>=3&&ordinary>=Math.max(1000,2*c.subs))||
         (top.time>=now-30*DAY&&top.views>=Math.max(10000,c.subs*5)));
      index.get(key).push({c,lang,niche,top,strong,ordinary,n:mature.length,titles:videos.length});
    }
  }
  const pool=[];
  for(const [key,rows] of index){
    if(rows.filter(x=>x.titles>=2).length<2||rows.length<2||!rows.some(x=>x.strong)||rows.reduce((s,x)=>s+x.titles,0)<4)continue;
    const phrase=key.split('|').at(-1);
    const good=rows.filter(x=>x.strong).sort((a,b)=>b.top.views-a.top.views);
    const {c,lang,niche,top,ordinary,n}=good[0];
    const queries=[...new Set([phrase,...rows.map(x=>x.top.title.slice(0,115))])].slice(0,3);
    if(queries.length<3)continue;
    const base=model.custom(phrase,{language:lang,country:c.country,format:c.production_style});
    if(!base)continue;
    const baseline=model.rpmEvidence({...base,niche},[],[],rates).baseline;
    const sample=rows.map(x=>({id:x.c.id,title:x.c.title,videoId:x.top.id,views:x.top.views,
      measured:x.c.updated_at,strong:x.strong,titles:x.titles}));
    const rank=6+2*Number(baseline>=model.MIN_RPM)+Math.min(3,good.length)+good.length/rows.length+
      Number(rows.some(x=>x.titles>=2&&x.c.id!==c.id))+Math.log10(1+top.views/10000)-Math.log10(frequencies.get(phrase));
    pool.push({...base,source:'tube',label:(c.subniche_ru||niche)+' · '+phrase,niche,baseline,rank,queries,
      mined:true,sample,examples:[],anchor:{proof:tools.seriesProof(c),id:c.id,title:c.title,videoId:top.id,videoTitle:top.title,views:top.views,
      published:top.published_at,subs:c.subs,measured:c.updated_at,found:c.added_at,first:c.first_video_at,
      ageKnown:c.videos_count<=c.videos.length,via:phrase,median:ordinary,sample:n,steady:n>=3&&ordinary>=Math.max(1000,2*c.subs)}});
  }
  const used=new Set();
  return pool.sort((a,b)=>b.rank-a.rank).filter(i=>{
    if(used.has(i.anchor.id))return false;
    used.add(i.anchor.id);return true;
  });
}
