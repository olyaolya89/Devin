import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { identify,groupSignals } from '../collector/signals.mjs';

const window={};
for(const script of ['catalogue.js','niche-analysis.js','opportunities.js']){
  vm.runInNewContext(readFileSync(new URL('../'+script,import.meta.url),'utf8'),{window});
}
const now=Date.now(),date=d=>new Date(now-86400000*d).toISOString();
const video=(id,views,age)=>({id,views,published_at:date(age),title:'Remote islands in winter',duration_sec:800});
const anchor={id:'independent',title:'New creator',country:'US',language:'en',notes_source:'gemini+video',
  production_style:'stock_footage',verified:true,niche_ai:'travel',subs:18,stale:true,first_video_at:date(8),
  videos_count:1,updated_at:date(1),videos:[video('first',500000,8)]};
const test=channels=>identify(channels,new Set(['example']),{en:['US']},window.NR_CATALOGUE_TOOLS,window.NR_NICHE_ANALYSIS,now).signals;
const [single]=test([anchor]);
assert.equal(single.anchor.breakout,true);
assert.equal(single.anchor.steady,false);
assert.equal(single.anchor.baseline,null);
assert.equal(single.anchor.ageKnown,true);
for(const patch of [{id:'example'},{labeled_role:'reference'},{updated_at:date(8)},{notes_source:'gemini'},
  {country:'CA'},{verified:false},{production_style:'talking_head'},{first_video_at:date(181)},
  ...[{made_for_kids:true},{duration_sec:180},{views_available:false},{published_at:date(-1)}].map(v=>({videos:[{...anchor.videos[0],...v}]}))]){
  assert.equal(test([{...anchor,...patch}]).length,0,JSON.stringify(patch));
}
const repeat={...anchor,first_video_at:date(20),subs:900,videos_count:5,videos:[video('a',1800,10),video('b',2000,11),video('c',2400,12),video('d',20000,2)]};
const [candidate]=test([repeat]);
assert.equal(candidate.anchor.ageKnown,false);
assert.equal(candidate.anchor.baseline,2000);
assert.equal(candidate.anchor.jump,true);
assert.equal(candidate.anchor.steady,true);
const groups=groupSignals([single,candidate,{...candidate,country:'GB'}],window.NR_OPPORTUNITIES,{});
assert.equal(groups.length,2);
assert.equal(groups[0].examples.length,1);
console.log('Discovery checks passed');
const { findPeers } = await import('../collector/signals.mjs');
const parent={...groups[0],label:'Жизнь на островах',refined:true,queries:['remote islands']};
findPeers([parent],['example','independent','candidate','wrong','old'].map(id=>({
  ...repeat,id,country:id==='wrong'?'GB':'US',subniche_ru:'Жизнь на островах',updated_at:date(id==='old'?35:4)
})),new Set(['example']),window.NR_CATALOGUE_TOOLS,now);
assert.deepEqual(parent.peers.map(c=>c.id),['candidate']);
assert.equal(parent.peers[0].matching,4);
const {mineTopics}=await import('../collector/pockets.mjs');
const study=(id,views)=>({...anchor,id,subs:200,first_video_at:date(30),videos_count:2,videos:[1,2].map(n=>({...video(id+n,views,12+n),title:'Remote islands winter '+id+n}))});
const inputs=[study('a',18000),study('b',31),study('example',20000),{...study('foreign',20000),country:'GB'}];
const mine=list=>mineTopics(list,new Set(['example']),{en:['US','GB']},window.NR_CATALOGUE_TOOLS,window.NR_OPPORTUNITIES,{},now);
assert.equal(mine(inputs).length,1);
assert.deepEqual(mine(inputs)[0].sample.map(x=>x.strong),[true,false]);
assert.equal(mine(inputs.slice(1)).length,0);
assert.equal(mine([inputs[0],inputs[0]]).length,0);
