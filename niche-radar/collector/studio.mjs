// Public, compact index for channel lookup and comparing alternative formats/markets.
import { readFile,writeFile } from 'node:fs/promises';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const read=file=>readFile(new URL(file,root),'utf8');
const window={};
vm.runInNewContext(await read('catalogue.js'),{window});
const t=window.NR_CATALOGUE_TOOLS;
const data=JSON.parse(await read('data/channels.json'));
const excluded=new Set(JSON.parse(await read('data/tube-sources.json')).ids);
const scan=Date.parse(data.generated_at);
const rows=[];
for(const original of data.channels){
  const c=t.checkTopic(original), measured=Date.parse(c.updated_at);
  if(!c.id||!c.verified||!t.topicConfirmed(c)||c.notes_source!=='gemini+video'||
    !c.production_style||c.production_style==='talking_head'||c.is_faceless===false||c.made_for_kids||
    !(measured<=scan&&scan-measured<30*86400000))continue;
  const videos=c.videos.filter(v=>v.duration_sec>180&&!v.made_for_kids&&!v.kids&&v.views_available!==false&&
    Number.isFinite(v.views)&&Date.parse(v.published_at)<=scan).map(v=>[v.id,v.title_original||v.title,v.views,v.published_at.slice(0,10),v.duration_sec]);
  if(!videos.length)continue;
  rows.push({faceless:!!t.seriesProof(c)&&c.is_faceless===true&&!c.has_ai_avatar&&!c.production_styles?.includes('talking_head'),proof:t.seriesProof(c),id:c.id,title:c.title,handle:c.handle,language:t.channelLanguage(c),country:c.country,
    format:c.production_style,niche:t.nicheFor(c),label:c.subniche_ru||c.niche_ru||c.title,subs:c.subs,
    measured:c.updated_at,first:c.first_video_at,known:!c.history_limited&&c.videos_count>0&&c.videos_count<=new Set(c.videos.map(v=>v.id)).size,
    reference:excluded.has(c.id)||Boolean(c.labeled_role),videos});
}
await writeFile(new URL('data/studio.json',root),JSON.stringify({date:data.generated_at,rows}));
console.log('Indexed channels:',rows.length);
