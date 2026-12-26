import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};
for(const file of ['catalogue','niche-analysis','opportunities','studio-model']){
 vm.runInNewContext(readFileSync(new URL('../'+file+'.js',import.meta.url),'utf8'),{window});
}
const m=window.RadarStudio,o=window.NR_OPPORTUNITIES;
const date='2026-12-20',first='2026-11-25';
const example={id:'a',first,measured:date,known:true,subs:250,niche:'test',label:'Ancient culture',country:'US',language:'en',format:'maps_graphics',
 videos:[180,182,360,600,300].map((s,i)=>['v'+i,'Ancient culture '+i,[500000,120000,3000,4000,5000][i],'2026-12-10',s])};
const c=m.summarize(example);
assert.equal(c.videos.length,4);
assert.equal(c.top[2],120000);
assert.equal(c.typical,4500);
assert.ok(!c.hit);
assert.ok(!m.summarize({...example,proof:{count:4,min:5000}}).hit);
const consistent={...example,proof:{count:4,min:5000},videos:example.videos.map(v=>[v[0],v[1],Math.max(v[2],5000),v[3],v[4]])};
assert.ok(m.summarize(consistent).hit);
assert.ok(!m.summarize({...consistent,known:false}).hit);
assert.equal(m.alternatives(c,[c,{...c,id:'b'},{...c,id:'d',country:'CA'}]).length,2);
assert.equal(m.cohort([c,c]).n,1);
const ids=['b','c'];
const r={date,version:4,item:{anchor:{id:'a'},source:'tube'},rivals:ids.map(id=>({id})),partial:false,
 independent:true,hops:2,checked:4,eligible:4,uncertain:[],topical:2,recentTitles:8,weeklyPressure:0,cloneChannels:0,
 reading:{entrants:ids.map(id=>({id,state:'growing',firstInNiche:first}))},
 rpm:{observed:2,count:2,evidence:[{value:2},{value:2}]}};
const now=Date.parse(date);
assert.equal(o.status(r,now),'recommended');
assert.ok(o.lowCompetition(r,now));
for(const overrides of [{uncertain:[{}]},{partial:true},{checked:1},{hops:0},{topical:8},{independent:false}]){
 assert.ok(!o.lowCompetition({...r,...overrides},now));
}
assert.equal(o.status({...r,rpm:{count:0}},now),'rpm_unknown');
assert.equal(o.status({...r,rpm:{count:2,observed:4,evidence:[{value:1.99},{value:6.01}]}},now),'rpm_low');
assert.ok(!o.lowCompetition(r,now+9*86400000));


const fresh={...consistent,faceless:true};
assert.equal(m.monthly(m.summarize(fresh),date).group,'new');
for(const patch of [{faceless:false},{faceless:undefined},{subs:1700},{known:false},{subs:0},
 {videos:Array.from({length:16},(_,i)=>['x'+i,'title',9000,'2026-12-10',360])}]){
 assert.equal(m.monthly(m.summarize({...fresh,...patch}),date),null);
}
assert.equal(m.monthly(m.summarize({...fresh,checked:date,videos:fresh.videos.slice(1,3)}),date).group,'watch');
