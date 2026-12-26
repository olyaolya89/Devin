// An outlier is evidence for a search, never sufficient for an entry recommendation.
const DAY = 86400000;
function middle(values) {
  values.sort((a,b)=>a-b);
  return (values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2;
}
const noise = new Set(('the this that there here have has how why what who when where will can did are was were your with you they his her about into for from and but all just never before after these those every most part full explained story stories finally getting deserve episode documentary video one our their without only not more its now like out than und die das ein eine der für mit von aus wie auf den sich por los las una que con del para como les des une pour dans').split(' '));
function phrases(titles) {
  const counts = new Map();
  for (const title of titles) {
    const words = (title.toLowerCase().match(/[\p{L}\d]+/gu) || []).filter(w => w.length >= 3 && !noise.has(w));
    const pairs = new Set(words.slice(1).map((w,i) => words[i]+' '+w));
    for (const pair of pairs) counts.set(pair,(counts.get(pair)||0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([pair])=>pair);
}

export function identify(channels, excluded, markets, tools, analysis, now) {
  const signals = [];
  let scanned = 0;
  for (const c of channels) {
    const measured = Date.parse(c.updated_at);
    // "stale" only means absent from the last rotating search. Use actual observation time.
    if (!c.id || excluded.has(c.id) || c.labeled_role || !(measured <= now && now-measured < 7*DAY)) continue;
    scanned++;
    const proof=tools.seriesProof(c);
    if(!proof)continue;
    const language = tools.channelLanguage(c);
    const format = c.production_style;
    if (!tools.allowedMarket(markets,language,c.country) || !c.verified || !tools.topicConfirmed(c) ||
        c.notes_source !== 'gemini+video' || !format || format === 'talking_head' || c.is_faceless === false ||
        c.made_for_kids || c.graduated || !Number.isFinite(c.subs) || c.subs < 0 || c.subs > 25000 ||
        !(Date.parse(c.first_video_at) >= now-180*DAY && Date.parse(c.first_video_at) <= now)) continue;
    const videos = analysis.analyseChannel({...c,videos:(c.videos||[]).filter(v=>!v.kids&&!v.made_for_kids)}, measured+DAY-1,181)
      .videos.filter(v=>v.time<=now && v.views!=null);
    const ageKnown = Boolean(c.videos_count && !c.history_limited && c.videos_count <= new Set(c.videos.map(v=>v.id)).size);
    const recent = videos.filter(v=>v.time>=now-30*DAY).sort((a,b)=>b.views-a.views);
    if (!recent.length) continue;
    const best = recent[0];
    const mature = videos.filter(v=>v.time<=measured-7*DAY);
    const others = mature.filter(v=>v.id!==best.id);
    const baseline = others.length>=3 ? middle(others.map(v=>v.views)) : null;
    const ordinary = mature.filter(v=>v.time>=now-45*DAY).slice(0,10);
    const median = ordinary.length>=3 ? middle(ordinary.map(v=>v.views)) : null;
    const steady = median!=null && median>=Math.max(1000,2*c.subs);
    const jump = baseline>0 && best.views>=Math.max(10000,baseline*3,2*c.subs);
    const breakout = best.views>=Math.max(100000,c.subs*10);

    const titles = [...new Set([best.title,...videos.map(v=>v.title)])].slice(0,9);
    const queries = phrases(titles);
    const anchor = {proof,id:c.id,title:c.title,subs:c.subs,videoId:best.id,videoTitle:best.title,views:best.views,
      published:best.publishedAt,first:c.first_video_at,ageKnown,measured:c.updated_at,found:c.added_at,
      seed:c.tube_seed,via:c.found_by_queries?.[0],baseline,median,sample:ordinary.length,steady,jump,breakout};
    const rank = 3*Number(steady)+Number(jump)+Number(breakout)+2*Number(ageKnown)+
      Math.log10(1+best.views/Math.max(100,c.subs))+Number(c.subs<=10000);
    signals.push({anchor,rank,language,country:c.country,format,niche:tools.nicheFor(c),
      label:c.subniche_ru || queries[0],titles,queries,source:'tube'});
  }
  return {scanned,signals:signals.sort((a,b)=>b.rank-a.rank)};
}

export function groupSignals(signals, model, rates) {
  const groups = new Map();
  for(const {titles,rank,...s} of signals) {
    if(!s.queries.length) continue;
    const item = model.custom(s.queries[0],s);
    if (!item) continue;
    const id = item.id;
    if(groups.has(id)) { groups.get(id).examples.push(s.anchor); continue; }
    const baseline = model.rpmEvidence(s,[],[],rates).baseline;
    groups.set(id,{...s,id,query:s.queries[0],baseline,examples:[],rank:rank+2*Number(baseline>=model.MIN_RPM)});
  }
  return [...groups.values()].sort((a,b)=>b.rank-a.rank || a.id.localeCompare(b.id));
}

// Catalogue matches help choose the next probes. Only the live YouTube sample
// can change the entry decision, as catalogue discovery favours popular videos.
export function findPeers(items,channels,excluded,tools,now) {
  const tokens=text=>new Set(tools.words(text).filter(w=>w.length>=3&&!noise.has(w)&&!/^[0-9]+$/.test(w)));
  const count=(a,b)=>[...a].filter(t=>b.has(t)).length;
  const pool=channels.filter(c=>c.verified && c.notes_source==='gemini+video' &&
    !excluded.has(c.id) && !c.labeled_role && Date.parse(c.updated_at)<=now && now-Date.parse(c.updated_at)<30*DAY);
  for(const item of items){
    const label=tokens(item.label);
    const queries=item.refined?item.queries.map(tokens):[];
    const peers=[];
    for(const c of pool){
      if(c.id===item.anchor.id || c.country!==item.country || tools.channelLanguage(c)!==item.language ||
         tools.nicheFor(c)!==item.niche || c.production_style!==item.format)continue;
      const subject=tokens(c.subniche_ru);
      const common=count(label,subject);
      const similar=common>=2 && common/Math.max(label.size,subject.size)>=0.5;
      const videos=c.videos.filter(v=>v.duration_sec>180 && !v.kids && !v.made_for_kids && v.views_available!==false &&
        Date.parse(v.published_at)<=now && now-Date.parse(v.published_at)<90*DAY).slice(0,12);
      if(videos.length<2)continue;
      const matches=videos.filter(v=>{
        const words=tokens(v.title_original||v.title);
        return queries.some(q=>count(q,words)>=Math.max(2,Math.ceil(q.size*0.66)));
      });
      if(!similar && (matches.length<2 || matches.length*2<videos.length)) continue;
      const sample=matches[0]||videos[0];
      peers.push({id:c.id,title:c.title,topic:c.subniche_ru,videoId:sample.id,videoTitle:sample.title_original||sample.title,
        measured:c.updated_at,subs:c.subs,matching:matches.length});
    }
    item.peers=peers.sort((a,b)=>b.matching-a.matching || b.measured.localeCompare(a.measured)).slice(0,6);
  }
}
