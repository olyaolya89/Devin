// Harness for niche-radar/live.js: loads the IIFE with a fake window + fetch so the
// discovery plan and the competition reading can be checked without an API key.
//
// Run it with:  node niche-radar/tests/test-live.mjs
//
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import vm from 'vm';

const SRC = process.argv[2] || fileURLToPath(new URL('../live.js', import.meta.url));
const code = readFileSync(SRC, 'utf8');
const catalogueCode = readFileSync(new URL('../catalogue.js', import.meta.url), 'utf8');
const MARKETS = JSON.parse(readFileSync(new URL('../collector/markets.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-11-20T12:00:00Z');
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [NOW])); }
  static now() { return NOW; }
}

let assertions = 0, failures = 0;
const ok = (cond, name, extra) => {
  assertions++;
  if (cond) console.log(`  ok   ${name}`);
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''}`); }
};
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, want: b });

// ---- fixtures ---------------------------------------------------------------------
const PROBE = "How 10,000 People Live on the World's Biggest Cruise Ship";
const CATALOGUE = [
  { id: 'UCself', title: 'Civilization Engine', niche: 'engineering', language: 'en', country: 'US', score: 90,
    videos: [{ id: 'v1', title: PROBE, views: 3737406, is_outlier: true },
             { id: 'v2', title: 'The 5 Biggest Container Ships. Why Do Captains Fear Them?', views: 2004424, is_outlier: true }],
    avg_views_first_5: 1243069 },
  { id: 'UCww2', title: 'The Forgotten Front', niche: 'history', language: 'en', country: 'US', score: 70,
    videos: [{ id: 'v3', title: 'Why Chinese Soldiers Dreaded the Turkish Brigade in Korea', views: 588000, is_outlier: true }],
    avg_views_first_5: 300000, competition: { checked_at: '2026-11-01', index: 80 } },
  { id: 'UCgrown', title: 'Grown Rival', niche: 'engineering', language: 'en', country: 'US', score: 40,
    graduated: true, videos: [{ id: 'v4', title: 'Giant Machines Explained', views: 10 }] },
  { id: 'UCnovid', title: 'No Videos', niche: 'science', language: 'en', country: 'US', videos: [] },
];
const QUERIES = {
  modifiers: ['explained', 'documentary'],
  queries: [
    { text: 'the engineering behind', niche: 'engineering', lang: 'en' },
    { text: 'history explained stick figures', niche: 'history', lang: 'en' },
    { text: 'plate tectonics explained', niche: 'science', lang: 'en' },
    { text: 'retirement mistakes explained', niche: 'finance', lang: 'en' },
  ],
};
const RPM = {
  niches: { engineering: { ru_name: 'Инженерия', us: 7, other: 4 }, other: { ru_name: 'Другое', us: 4, other: 3 } },
  country_to_region: { US: 'us' }, lang_to_region: { en: 'us' }, region_ru: { us: 'США/UK' },
};
const SEARCH_PAGE = [
  ['UCnext', 'NEXT ENGINE', "The world's largest Cruise ship. How 10,000 People Live on a Giant Cruise Ship?", '2026-10-05T00:00:00Z'],
  ['UCpresh', 'Preshcute Builds', PROBE, '2026-10-26T00:00:00Z'],
  ['UCaurio', 'AURIO', "Life Inside the World's Biggest Cruise Ship | How 10,000 People Live in This Floating City", '2026-09-05T00:00:00Z'],
  ['UCroyal', 'ROYAL ARCHIVES', "Inside a Giant CRUISE SHIP |How 10,000 PEOPLE Live on the World's Biggest CRUISE SHIP!", '2026-10-22T00:00:00Z'],
  ['UCbeyond', 'Beyond Facts', "Inside the World's Largest Cruise Ship Ever Built", '2026-06-05T00:00:00Z'],
  ['UCnoise', 'CTV News', "Crews begin production of Canada's largest ever polar icebreaker", '2026-10-01T00:00:00Z'],
  ['UCself', 'Civilization Engine', PROBE, '2026-09-05T00:00:00Z'],
  ['UCportuguese', 'Portuguese Rival', PROBE, '2026-11-02T00:00:00Z'],
  ['UCmixedCountry', 'Brazilian English', PROBE, '2026-11-02T00:00:00Z'],
  ['UCunknown', 'Unknown Language', PROBE, '2026-11-02T00:00:00Z'],
];

// ---- fake environment -------------------------------------------------------------
const calls = [];
function makeSandbox({ searchLimit = Infinity, searchError } = {}) {
  let searchesMade = 0;
  const win = {};
  const fakeFetch = async (input, options) => {
    const url = String(input);
    if (url.includes('queries.json')) return { ok: true, json: async () => QUERIES };
    if (url.includes('rpm_baseline.json')) return { ok: true, json: async () => RPM };
    const u = new URL(url);
    const resource = u.pathname.split('/').pop();
    calls.push({ resource, params: Object.fromEntries(u.searchParams), apiKey: options?.headers?.['x-goog-api-key'] });
    if (resource === 'search') {
      if (searchError) return {
        ok: false, status: searchError.status, json: async () => ({ error: searchError.body }),
      };
      if (++searchesMade > searchLimit) return {
        ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }),
      };
      if (u.searchParams.get('q') === 'empty topic') return { ok: true, json: async () => ({ items: [] }) };
      if (u.searchParams.get('q') === 'cruise ships') return { ok: true, json: async () => ({ items: [
        { id: { videoId: 'topic1' }, snippet: { channelId: 'UCnext' } },
        { id: { videoId: 'topic2' }, snippet: { channelId: 'UCnext' } },
        { id: { videoId: 'topic3' }, snippet: { channelId: 'UCpresh' } },
        { id: { videoId: 'topic3' }, snippet: { channelId: 'UCpresh' } },
        { id: { videoId: 'deleted' }, snippet: { channelId: 'UCgone' } },
        { id: { videoId: 'topicPortuguese' }, snippet: { channelId: 'UCportuguese' } },
        { id: { videoId: 'topicBritish' }, snippet: { channelId: 'UCbritish' } },
      ] }) };
      return { ok: true, json: async () => ({
        items: SEARCH_PAGE.map(([cid, cname, title, pub]) => ({
          id: { videoId: 'search-' + cid },
          snippet: { channelId: cid, channelTitle: cname, title, publishedAt: pub },
        })),
      }) };
    }
    if (resource === 'channels') {
      const ids = (u.searchParams.get('id') || '').split(',');
      return { ok: true, json: async () => ({ items: ids.map(id => ({
        id,
        snippet: { title: 'Rival ' + id, customUrl: '@' + id, country: id === 'UCmixedCountry' ? 'BR' : id === 'UCbritish' ? 'GB' : 'US',
          description: 'ships and engineering', thumbnails: { medium: { url: 't.jpg' } },
          localized: { title: 'Rival ' + id, description: 'ships and engineering' } },
        statistics: { subscriberCount: '5000', viewCount: '900000', videoCount: id === 'UCnext' ? '60' : '12', hiddenSubscriberCount: id === 'UCpresh' },
        contentDetails: { relatedPlaylists: { uploads: 'UU' + id } },
      })) }) };
    }
    if (resource === 'playlistItems') {
      const next = u.searchParams.get('playlistId') === 'UUUCnext';
      const secondPage = u.searchParams.get('pageToken') === 'second';
      const indexes = secondPage ? [5] : [1, 2, 3, 4];
      return { ok: true, json: async () => ({
        items: indexes.map(i => ({ contentDetails: { videoId: 'vid' + i } })),
        nextPageToken: next && !secondPage ? 'second' : undefined,
      }) };
    }
    if (resource === 'videos') {
      const ids = (u.searchParams.get('id') || '').split(',');
      // A multi-language channel: Spanish is the default locale, English is the
      // localization that hl=en returns. This is the exact shape that used to make a
      // US-facing channel read as Spanish.
      return { ok: true, json: async () => ({ items: ids.filter(id => id !== 'deleted').map((id, i) => ({
        id,
        snippet: { title: i === 0 ? 'Cómo Viven 10.000 Personas en el Crucero Más Grande' : 'Otro documental de barcos ' + i,
          description: 'd', tags: ['ships'], publishedAt: id === 'vid5' ? '2024-09-01T00:00:00Z' : '2026-09-0' + (i + 1) + 'T00:00:00Z',
          channelId: ({ topic3: 'UCpresh', topicPortuguese: 'UCportuguese', topicBritish: 'UCbritish' })[id] || 'UCnext',
          channelTitle: 'Cruise channel',
          defaultAudioLanguage: id.includes('portuguese') || id === 'topicPortuguese' ? 'pt-BR'
            : id.includes('unknown') ? 'und' : id === 'vid2' ? 'es' : 'en-US',
          defaultLanguage: id.includes('unknown') ? undefined : 'en',
          localized: { title: i === 0 ? PROBE : 'Another ship documentary ' + i },
          thumbnails: { medium: { url: 'v.jpg' } } },
        statistics: { viewCount: String(100000 * (i + 1)) },
        contentDetails: { duration: 'PT21M30S' },
      })) }) };
    }
    return { ok: true, json: async () => ({ items: [] }) };
  };
  const sandbox = { window: win, fetch: fakeFetch, URL, console, Date: TestDate, Math, JSON, Set, Map, Number, String, Object, Array, RegExp, Promise, isNaN, parseInt, parseFloat, setTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(catalogueCode, sandbox);
  vm.runInContext(code, sandbox);
  return win;
}

console.log('live.js discovery engine');
const win = makeSandbox();
ok(!!win.NR_LIVE && typeof win.NR_LIVE.run === 'function', 'exposes NR_LIVE.run');

const res = await win.NR_LIVE.run(
  { key: 'k', markets: MARKETS, maxQueries: 9, catalogue: CATALOGUE },
  () => {},
);

const searches = calls.filter(c => c.resource === 'search');
console.log('\nquery plan');
searches.forEach(s => console.log(`     q="${s.params.q}" dur=${s.params.videoDuration} order=${s.params.order}`));

// This fixture only has two minable channels, so the plan mines both and fills the rest
// with seeds. The 2:1 ratio is checked separately against a catalogue big enough for it.
eq(res.mined, 2, 'mines every minable channel in the catalogue');
eq(res.mined + res.explored, res.queries, 'mined + explored accounts for every query');
// A fresh discovery search comes first even when the quota allows just one request.
eq(searches[0].params.order, 'date', 'discovery starts with recent videos');
ok(searches.slice(1, 3).every(s => s.params.order === 'relevance'), 'mined titles follow discovery');
ok(searches.slice(3).some(s => s.params.order === 'viewCount'), 'discovery also searches popular videos');
eq((NOW - Date.parse(searches[0].params.publishedAfter)) / 86400000, 120, 'seed queries use the same 120-day window as the collector');
ok(searches.some(s => s.params.videoDuration === 'long'), 'searches long-form, not only medium');
ok(searches.every(s => s.params.maxResults === '50'), 'asks for a full result page');

// Channels already in the catalogue must not be re-fetched.
const fetchedIds = calls.filter(c => c.resource === 'channels' && c.params.part.includes('contentDetails')).flatMap(c => (c.params.id || '').split(','));
ok(!fetchedIds.includes('UCself'), 'does not spend quota re-fetching known channels');
ok(fetchedIds.includes('UCnext'), 'fetches details for newly found channels');
ok(calls.filter(c => c.resource === 'channels' && c.params.part.includes('contentDetails')).every(c => c.params.hl === 'en'), 'channels.list asks for English metadata');
ok(calls.filter(c => c.resource === 'videos' && c.params.part.includes('contentDetails')).every(c => c.params.hl === 'en'), 'videos.list asks for English metadata');

console.log('\ncompetition measured from the same pages');
const patch = (res.competition || []).find(p => p.id === 'UCself');
ok(!!patch, 'produces a competition patch for the mined channel');
if (patch) {
  const k = patch.competition;
  console.log(`     index=${k.index} ${k.verdict_ru}  rivals=${k.rival_channels} clones=${k.clone_channels}/${k.clone_videos} share=${k.clone_share}`);
  eq(k.clone_channels, 4, 'counts the four channels copying the title');
  eq(k.rival_channels, 5, 'counts rivals on the topic, excluding unrelated news');
  ok(!k.top_rivals.some(r => r.id === 'UCself'), 'never counts the channel against itself');
  ok(!k.top_rivals.some(r => r.id === 'UCnoise'), 'excludes unrelated results');
  ok(!k.top_rivals.some(r => ['UCportuguese', 'UCmixedCountry', 'UCunknown'].includes(r.id)), 'excludes mismatched languages, unsupported countries, and unknown languages');
  eq(k.language, 'en', 'measurement is tagged with the verified language');
  eq(k.index, null, 'a single mined page never yields a competition index');
  eq(k.videos_seen, 6, 'counts only distinct verified videos from other authors');
  eq(k.clones_30d, 2, 'counts copies published in the last 30 days');
}

console.log('\nlanguage of newly found channels');
const found = res.channels[0];
ok(!!found, 'returns the new channels it analysed');
if (found) {
  console.log(`     language=${found.language} languages=${JSON.stringify(found.languages)} source=${found.language_source} multilang=${found.is_multilang}`);
  eq(found.language, 'en', 'US channel with predominantly English audio reads as English');
  ok(found.languages.includes('es'), 'keeps the channel\'s own language too');
  ok(found.is_multilang === true, 'marks it multi-language');
  ok(!found.competition, 'another channel’s discovery query cannot supply a competition reading');
  ok(found.cluster && found.cluster.endsWith('|en'), 'cluster key uses the resolved language', found.cluster);
}
const expandedChannel = res.channels.find(channel => channel.id === 'UCnext');
ok(expandedChannel?.videos_count === 60 && expandedChannel.videos.length === 5, 'accepts larger channels and reads the second upload page');
eq(expandedChannel?.first_video_at, '2024-09-01T00:00:00Z', 'old first upload does not discard a channel with a recent upload');

// ---- ratio on a catalogue large enough to show it ---------------------------------
console.log('\nmine:explore ratio on a full catalogue');
calls.length = 0;
// Distinct subjects, because the planner de-duplicates identical query text — two
// channels whose titles reduce to the same words are one search, not two.
const SUBJECTS = ['cruise ships', 'container vessels', 'icebreakers', 'oil platforms', 'cargo planes',
  'submarines', 'tunnel borers', 'dry docks', 'crane barges', 'nuclear reactors'];
const big = SUBJECTS.flatMap((subject, i) => [0, 1, 2, 3].map(j => ({
  id: `UCbig${i}_${j}`, title: `Channel ${i}-${j}`, niche: 'engineering', language: 'en', country: 'US', score: 50 + i,
  videos: [{ id: `b${i}${j}`, title: `How ${subject} really ${['work', 'fail', 'get built', 'get scrapped'][j]} explained`, views: 500000, is_outlier: true }],
  avg_views_first_5: 300000,
})));
const win2 = makeSandbox();
const res2 = await win2.NR_LIVE.run({ key: 'k', markets: MARKETS, maxQueries: 9, catalogue: big }, () => {});
console.log(`     mined=${res2.mined} explored=${res2.explored}`);
eq(res2.mined, 6, 'two of every three queries dig into clusters');
eq(res2.explored, 3, 'one of every three queries explores new niches');

const partial = await makeSandbox({ searchLimit: 1 }).NR_LIVE.run({
  key: 'k', markets: MARKETS, maxQueries: 4, catalogue: CATALOGUE,
});
eq(partial.queries, 1, 'reports only completed search requests');
eq(partial.plannedQueries, 4, 'reports the planned search request count');
ok(partial.channels.some(channel => channel.id === 'UCnext'), 'imports candidates after search quota runs out');
ok(partial.stopped.includes('квота поисковых запросов'), 'identifies search quota exhaustion');

console.log('\nfilters restrict the plan');
calls.length = 0;
const win3 = makeSandbox();
await win3.NR_LIVE.run({ key: 'k', markets: MARKETS, maxQueries: 4, catalogue: CATALOGUE, niche: 'history' }, () => {});
const q3 = calls.filter(c => c.resource === 'search').map(s => s.params.q);
ok(q3.some(q => /chinese soldiers/i.test(q)), 'mines only the chosen niche', q3);
ok(!q3.some(q => /cruise ship/i.test(q)), 'leaves other niches alone', q3);

console.log('\nsearch by topic');
calls.length = 0;
const topic = await win.NR_LIVE.searchTopic({ key: 'k', query: ' cruise ships ', days: 90, language: 'en', region: 'US', markets: MARKETS, order: 'viewCount' });
eq(calls[0].params.q, 'cruise ships', 'searches the given topic');
eq(calls[0].params.relevanceLanguage, 'en', 'sends the selected language');
eq(calls[0].params.regionCode, 'US', 'sends the selected country');
eq((NOW - Date.parse(calls[0].params.publishedAfter)) / 86400000, 90, 'sends the selected publication window');
eq(calls.map(call => call.resource), ['search', 'videos', 'channels'], 'fetches channel and video statistics in batches');
eq(topic.units, 102, 'reports search and statistics quota');
eq(topic.videos.map(video => video.id), ['topic1', 'topic2', 'topic3'], 'keeps search order and excludes duplicates and unavailable videos');
eq(topic.channels.find(channel => channel.id === 'UCnext')?.views, 300000, 'aggregates matched views by channel');
eq(topic.channels.find(channel => channel.id === 'UCpresh')?.subs, null, 'keeps hidden subscriber count unknown');
const empty = await win.NR_LIVE.searchTopic({ key: 'k', query: 'empty topic', days: 30, language: 'en', region: 'US', markets: MARKETS, order: 'relevance' });
eq(empty, { videos: [], channels: [], rawVideos: 0, units: 100 }, 'skips detail calls when the search returns nothing');

const probe = await win.NR_LIVE.probeCompetition({ key: 'k', channelId: 'UCself', title: PROBE, language: 'en', region: 'US', markets: MARKETS, catalogue: [
  { id: 'UCnext', language: 'pt', country: 'PT' },
] });
ok(!probe.patch.competition.top_rivals.some(rival => rival.id === 'UCnext'), 'excludes a known Portuguese channel even when a result has English audio');

console.log('\nYouTube API access errors');
const accessCases = [
  [403, 'ACCESS_DENIED', 'Permission denied on the service.', /проверьте ключ/i],
  [403, 'SERVICE_DISABLED', 'Permission denied', /выключен YouTube Data API/],
  [403, 'API_KEY_SERVICE_BLOCKED', 'Permission denied', /список разрешённых/],
  [403, 'API_KEY_HTTP_REFERRER_BLOCKED', 'Permission denied', /не разрешён для текущего сайта/],
  [403, 'API_KEY_IP_ADDRESS_BLOCKED', 'Permission denied', /ограничением «Веб-сайты»/],
  [400, 'API_KEY_INVALID', 'API key not valid', /ключ YouTube Data API недействителен/i],
];
for (const [status, reason, message, expected] of accessCases) {
  calls.length = 0;
  const { NR_LIVE: live } = makeSandbox({ searchError: { status, body: { message, details: [{ reason }] } } });
  let error;
  try { await live.run({ key: 'test-key', markets: MARKETS, maxQueries: 4, catalogue: CATALOGUE }); }
  catch (caught) { error = caught; }
  ok(error instanceof live.ApiDisabled && expected.test(error.message), 'explains ' + reason, error?.message);
  eq(calls.map(call => call.resource), ['search'], 'stops further calls after ' + reason);
  ok(calls[0]?.apiKey === 'test-key' && !('key' in calls[0].params), 'sends the API key only in the request header');
}
const { NR_LIVE: deniedProbe } = makeSandbox({ searchError: {
  status: 403, body: { message: 'Permission denied on the service.', errors: [{ reason: 'forbidden' }] },
} });
let probeError;
try { await deniedProbe.probeCompetition({ key: 'k', channelId: 'UCself', title: PROBE, language: 'en', region: 'US', markets: MARKETS }); }
catch (error) { probeError = error; }
ok(probeError instanceof deniedProbe.ApiDisabled && /HTTP 403/.test(probeError.message), 'reports an access denial when probing competition');

console.log(`\n${assertions - failures}/${assertions} checks passed`);
process.exit(failures ? 1 : 0);
