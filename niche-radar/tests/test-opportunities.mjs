import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { estimateVideoRpm } from '../collector/nexlev-rpm.mjs';

const now = Date.parse('2026-12-11T12:00:00Z');
const day = 86400000;
const date = days => new Date(now - days * day).toISOString();
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
const releases = [2, 8, 14, 21, 33];
const subjects = [
  'frozen northern runways', 'private regional carriers', 'coastal rescue helicopters',
  'aboriginal transport routes', 'early electric turbines', 'kids colouring animation', 'one-off aviation stories',
];
const channels = subjects.map((topic, index) => {
  const id = 'channel-' + index;
  return {
    id, contentDetails: { relatedPlaylists: { uploads: id } },
    statistics: { videoCount: String(releases.length), subscriberCount: '500' },
    snippet: { title: topic, country: 'CA' }, status: { madeForKids: index === 5 },
  };
});
const videos = channels.flatMap((channel, i) => releases.map((age, j) => ({
  id: 'video-' + i + '-' + j,
  snippet: { title: i === 6 && j >= 2 ? 'Canadian gardening season chapter ' + j :
    'Canadian aviation ' + subjects[i] + ' chapter ' + j, channelId: channel.id,
    publishedAt: date(age), defaultAudioLanguage: 'en', tags: [] },
  contentDetails: { duration: 'PT12M' },
  statistics: { viewCount: String(i < 3 ? (j === 1 ? 60000 : 13000) : 500) },
})));
const known = channels.map((channel, index) => ({
  id: channel.id, title: channel.snippet.title, country: 'CA', language: 'en',
  added_at: date(3), niche: 'aviation', niche_ai: 'aviation', production_style: 'stock_footage', verified: true, is_faceless: true,
  rpm: [5, 4.2, 18, 30, null, null][index], rpm_source: ['nexlev', 'nexlev', 'baseline', 'ai', null, null][index],
  videos: videos.filter(video => video.snippet.channelId === channel.id).map(video => ({
    id: video.id, title: video.snippet.title, published_at: video.snippet.publishedAt,
    duration_sec: 720, views: Number(video.statistics.viewCount),
  })),
}));
const searches = [];
const fetch = async input => {
  const url = new URL(input);
  const type = url.pathname.split('/').at(-1);
  const q = url.searchParams.get('q');
  const ids = (url.searchParams.get('id') || '').split(',');
  let items;
  if (type === 'search') {
    searches.push(q);
    const pool = q === 'canadian aviation' ? videos.filter(v => !v.id.startsWith('video-4-')) : videos;
    items = pool.map(video => ({ id: { videoId: video.id } }));
  } else if (type === 'videos') items = videos.filter(video => ids.includes(video.id));
  else if (type === 'channels') items = channels.filter(channel => ids.includes(channel.id));
  else if (type === 'playlistItems') items = videos.filter(video => video.snippet.channelId === url.searchParams.get('playlistId'))
    .map(video => ({ contentDetails: { videoId: video.id } }));
  else assert.fail(type);
  return { ok: true, json: async () => ({ items }) };
};
const window = {};
const vmContext = vm.createContext({ window, Date: TestDate, fetch, URL, URLSearchParams, console });
for (const filename of ['catalogue.js', 'niche-analysis.js', 'live.js', 'opportunities.js']) {
  vm.runInContext(await readFile(new URL('../' + filename, import.meta.url), 'utf8'), vmContext);
}
const engine = window.NR_OPPORTUNITIES;
const markets = { en: ['CA'] };
const item = engine.custom('canadian aviation', { language: 'en', country: 'CA', format: 'stock_footage' });
const result = await engine.measure(item, { key: 'dummy', markets, channels: known, rates: {} });
assert.equal(searches.length, 4, 'bounded two-stage search');
assert.equal(result.hops, 2, 'searches additional rival titles in the verified market');
assert.equal(result.reading.rivals, 5, 'adds the second-round rival and excludes children’s content and incidental hits');
assert.ok(!result.rivals.some(channel => channel.id === 'channel-6'));
assert.equal(result.reading.growing, 3);
assert.equal(result.weeklyPressure, 0);
assert.equal(result.rpm.count, 2, 'broad and AI estimates cannot count as channel evidence');
assert.equal(result.rpm.observed, 4.6);
assert.equal(engine.status(result, now), 'recommended');
assert.equal(engine.status({ ...result, rpm: { observed: 14, count: 1 } }, now), 'rpm_unknown');
assert.equal(engine.status({ ...result, rpm: { observed: 3.99, count: 2 } }, now), 'rpm_low');
assert.equal(engine.status({ ...result, weeklyPressure: 6 }, now), 'crowded');
assert.equal(engine.status({ ...result, cloneChannels: 5 }, now), 'crowded');
assert.equal(engine.status({ ...result, hops: 0 }, now), 'insufficient');
assert.equal(engine.status({ ...result, partial: true }, now), 'insufficient');
assert.equal(engine.status(result, now + 7 * day), 'stale');
assert.equal(engine.caseStudies().length, 7);
const added = engine.rpmEvidence(item, result.rivals, [], {}, now, {
  'channel-0': { value: 5.5, kind: 'nexlev', date: date(2) },
  'channel-1': { value: 4.5, kind: 'youtube_analytics', date: date(0) },
  'channel-2': { value: 7, kind: 'nexlev', date: date(91) },
  'unrelated': { value: 30, kind: 'nexlev', date: date(0) },
});
assert.equal(added.count, 2, 'uses only current entries for direct competitors');
assert.equal(added.observed, 5);
assert.equal(engine.inMarket(item, 'US', { en: ['CA', 'US'] }).country, 'US');
assert.equal(engine.inMarket(item, 'DE', { en: ['CA'] }), null);
const discovered = engine.hypotheses(known, markets, now);
assert.ok(discovered.some(item => item.source === 'catalogue' && item.query.includes('aviation')));
assert.ok(discovered.every(item => item.country === 'CA'));
const expired = known.map(channel => ({ ...channel, added_at: date(22), updated_at: date(0) }));
assert.ok(engine.hypotheses(expired, markets, now).every(item => item.source !== 'catalogue'));
const providerCalls = [];
const estimates = await estimateVideoRpm([
  { id: 'UC' + 'a'.repeat(22), videoId: 'v'.repeat(11) },
  { id: 'UC' + 'a'.repeat(22), videoId: 'w'.repeat(11) },
  { id: 'UC' + 'b'.repeat(22), videoId: 'x'.repeat(11) },
  { id: 'UC' + 'c'.repeat(22), videoId: 'y'.repeat(11) },
], 'test-token', async (url, options) => {
  assert.equal(options.headers.Authorization, 'Bearer test-token');
  assert.equal(url.searchParams.has('key'), false);
  const videoId = url.searchParams.get('videoId');
  providerCalls.push(videoId);
  if (videoId.startsWith('x')) return { ok: false, status: 429 };
  return { ok: true, json: async () => ({ success: true, videoId, video: { lengthSec: 720 }, prediction: { rpm: 5.2 } }) };
});
assert.deepEqual(providerCalls, ['v'.repeat(11), 'x'.repeat(11)]);
assert.equal(estimates['UC' + 'a'.repeat(22)].value, 5.2);
assert.equal(result.recent.comparable, 5);
assert.equal(result.recent.growing, 3);
assert.equal(engine.status({ ...result, recent: { comparable: 3, growing: 1 } }, now), 'cooling');
assert.equal(engine.status({ ...result, reading: { ...result.reading, score: null, comparable: 3, growing: 1 } }, now), 'early');
assert.equal(engine.status({ ...result, rpm: { observed: 6, count: 2, evidence: [{value: 1}, {value: 11}] } }, now), 'rpm_low');
const single = { ...known[0], subs: 500, videos: [{ ...known[0].videos[0], views: 150000 }] };
assert.ok(engine.hypotheses([single], markets, now).some(i => i.anchor?.breakout));
assert.ok(!engine.hypotheses([{ ...single, history_limited: true }], markets, now).some(i => i.anchor));
const watched = window.NR_CATALOGUE_TOOLS.checkTopic({ ...known[0], notes_source: 'gemini+video',
  production_styles: ['2d_animation'], production_style: 'screencast_slides' });
assert.equal(watched.production_style, '2d_animation');
const variants = engine.languageCases();
assert.equal(new Set(variants.map(i => i.id)).size, 7);
assert.equal(variants.filter(i => i.format === '3d_animation').length, 4);
console.log('Opportunity ranking, expansion, freshness and RPM checks passed.');

const tubeItem={...item,source:'tube',anchor:{id:result.reading.entrants[0].id}};
assert.equal(engine.status({...result,item:tubeItem},now),'insufficient','Require five independent entrants beyond the channel which triggered discovery');
assert.equal(engine.status({...result,independent:true,item:{...tubeItem,anchor:{id:'another'}}},now),'recommended');
const verifiedMarket={...result,independent:true,topical:7,recent:{comparable:3,growing:2},item:{...tubeItem,anchor:{id:'another'}}};
assert.ok(engine.lowCompetition(verifiedMarket,now));
for(const patch of [{partial:true},{weeklyPressure:3},{topical:14},{cloneChannels:3},{independent:false},{recent:{comparable:1,growing:1}},{rivals:Array(11).fill({})}]){
  assert.equal(engine.lowCompetition({...verifiedMarket,...patch},now),false);
}
assert.equal(engine.lowCompetition({...verifiedMarket,rpm:{count:0}},now),true);
assert.equal(engine.status({...verifiedMarket,rpm:{count:0}},now),'rpm_unknown');
