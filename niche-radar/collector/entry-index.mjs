import { readFile, rename, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { estimateVideoRpm } from './nexlev-rpm.mjs';

const directory = new URL('../', import.meta.url);
const output = new URL('data/entry-index.json', directory);
const temporary = new URL('data/entry-index.json.tmp', directory);
const readJson = async path => JSON.parse(await readFile(new URL(path, directory), 'utf8'));

const key = process.env.YOUTUBE_API_KEY?.split(',')[0].trim();
const quick = process.env.NICHES_ONLY === 'true';
if (!key) {
  console.log('No YouTube API key. Entry index refresh skipped.');
  process.exit(0);
}

const window = {};
const context = vm.createContext({ window, fetch, URL, URLSearchParams });
for (const file of ['catalogue.js', 'niche-analysis.js', 'live.js', 'opportunities.js']) {
  vm.runInContext(await readFile(new URL(file, directory), 'utf8'), context, { filename: file });
}
const catalogue = window.NR_CATALOGUE_TOOLS;
const analysis = window.NR_NICHE_ANALYSIS;
const opportunityModel = window.NR_OPPORTUNITIES;
const [data, markets, rates, previous] = await Promise.all([
  readJson('data/channels.json'),
  readJson('collector/markets.json'),
  readJson('collector/rpm_baseline.json'),
  readJson('data/entry-index.json').catch(error => {
    if (error.code === 'ENOENT') return { channels: {}, attempts: {} };
    throw error;
  }),
]);
const channels = data.channels.map(catalogue.checkTopic);
const catalogueEntries = new Map(channels.map(channel => [channel.id, channel]));
const readings = Object.fromEntries(Object.entries(previous.channels || {}).filter(([id, reading]) =>
  catalogueEntries.has(id) && analysis.readingIsFresh(reading)
  && reading.scopeKey === JSON.stringify(analysis.channelScope(catalogueEntries.get(id)))));
const attempted = previous.attempts || {};
const candidates = channels.filter(channel => channel.production_style &&
  catalogue.allowedMarket(markets, catalogue.channelLanguage(channel), channel.country) &&
  (channel.labeled_role === 'reference' || (channel.verified === true && !channel.stale && !channel.graduated &&
    (Date.now() - Date.parse(channel.added_at) < 7 * 86400000 || readings[channel.id]))));
const attempts = Object.fromEntries(candidates.flatMap(channel => attempted[channel.id] ? [[channel.id, attempted[channel.id]]] : []));
const now = new Date().toISOString();
const oldestFirst = (a, b) => String(attempts[a.id] || '').localeCompare(String(attempts[b.id] || ''))
  || a.id.localeCompare(b.id);
const references = candidates.filter(channel => channel.labeled_role === 'reference').sort(oldestFirst).slice(0, 2);
const discovery = candidates.filter(channel => channel.labeled_role !== 'reference').sort(oldestFirst).slice(0, 1);
const today = Date.parse(now);
const day = Math.floor(today / 86400000);
const hypotheses = opportunityModel.hypotheses(channels, markets, today);
const attemptsForNiches = Object.fromEntries(Object.entries(previous.opportunity_attempts || {}).filter(([, date]) =>
  today - Date.parse(date) < 30 * 86400000));
const opportunities = Object.fromEntries(Object.entries(previous.opportunities || {}).filter(([, result]) =>
  opportunityModel.status(result, today) !== 'stale'));
const byOldestAttempt = (a, b) => String(attemptsForNiches[a.id] || '').localeCompare(String(attemptsForNiches[b.id] || ''));
const preferred = day % 3 === 0 ? 'case_study' : 'catalogue';
const eligibleNiches = hypotheses.filter(item => today - (Date.parse(attemptsForNiches[item.id]) || 0) >= 7 * 86400000)
  .sort((a, b) => byOldestAttempt(a, b) ||
    Number(opportunityModel.rpmEvidence(b, [], [], rates).baseline >= 4) -
    Number(opportunityModel.rpmEvidence(a, [], [], rates).baseline >= 4));

const priorSearches = [process.env.YOUTUBE_DISCOVERY_SEARCHES, process.env.YOUTUBE_COMPETITION_SEARCHES];
const hasSearchCounts = priorSearches.every(value => /^\d+$/.test(value || ''));
const searchBudget = quick ? 18 : hasSearchCounts ? Math.max(0, 100 - priorSearches.reduce((sum, value) => sum + Number(value), 0)) : 18;
let remaining = searchBudget;

// The existing video reviewer can resolve an unknown style. Cap the extra work per run.
let reviewsLeft = process.env.GEMINI_API_KEY ? 6 : 0;
function inspectFormats(rows) {
  const batch = rows.slice().sort((a, b) => (b.first_public_at || '').localeCompare(a.first_public_at || ''))
    .slice(0, reviewsLeft);
  if (!batch.length) return;
  reviewsLeft -= batch.length;
  try {
    const styles = JSON.parse(execFileSync('python', ['collector/review_formats.py'], {
      cwd: directory, input: JSON.stringify(batch), encoding: 'utf8', timeout: 125000,
      env: { PATH: process.env.PATH, GEMINI_API_KEY: process.env.GEMINI_API_KEY, PYTHONUTF8: '1' },
    }));
    for (const channel of batch) {
      if (!Object.hasOwn(styles, channel.id)) continue;
      channel.production_style = styles[channel.id];
      channel.formatFromVideo = true;
    }
  } catch {
    console.log('Video review unavailable. Unclassified channels remain outside the entry score.');
  }
}

async function measureOpportunity(item) {
  // Two searches for the main phrase, up to two alternative phrases and two follow-up searches.
  const maximum = 1 + Math.min(item.queries.length, 3) + 2;
  if (remaining < maximum) return false;
  remaining -= maximum;
  try {
    const result = await opportunityModel.measure(item, { key, markets, channels, rates, inspectFormats });
    // Keep an incomplete observation visible for diagnostics. Never promote it.
    if (!result.partial || !opportunities[item.id]) opportunities[item.id] = result;
    if (!result.partial) {
      attemptsForNiches[item.id] = now;
      if (opportunityModel.status(result, Date.now()) === 'rpm_unknown') {
        result.providerRpm = await estimateVideoRpm(result.references, process.env.NEXLEV_API_KEY?.trim());
        result.rpm = opportunityModel.rpmEvidence(item, result.rivals, channels, rates, Date.now(), {}, result.providerRpm);
      }
    }
    console.log(`Opportunity ${item.id}: ${opportunityModel.status(result, Date.now())}, channels ${result.checked}/${result.eligible}, direct ${result.rivals.length}, hops ${result.hops}, partial ${result.partial}`);
    return true;
  } catch (error) {
    console.log(`Opportunity refresh stopped: ${error instanceof window.NR_LIVE.QuotaExhausted ? 'quota' : 'data source unavailable'}`);
    return false;
  }
}

// Reserve checks for both original discoveries and comparison topics before individual channel refreshes.
const first = eligibleNiches.find(item => item.source === preferred) || eligibleNiches[0];
const other = eligibleNiches.find(item => item.source !== first?.source);
let sourceAvailable = !first || await measureOpportunity(first);
if (sourceAvailable && other && remaining >= 6) sourceAvailable = await measureOpportunity(other);
const batch = quick ? [] : first ? references : [...references, ...discovery];
for (const channel of batch) {
  if (!sourceAvailable) break;
  const scope = analysis.channelScope(channel);
  const plan = analysis.queryPlan({
    channels: [channel], language: scope.language, regions: [scope.country], focused: true,
  });
  if (new Set(plan.map(step => catalogue.words(step.query).join(' '))).size < 3) {
    attempts[channel.id] = now;
    continue;
  }
  if (remaining < plan.length) continue;
  remaining -= plan.length;
  try {
    const result = await window.NR_LIVE.researchNiche({ key, ...scope, markets, plan, catalogue: channels });
    if (result.stop || result.playlistFailures) {
      sourceAvailable = false;
      break;
    }
    attempts[channel.id] = now;
    const reading = analysis.entryAssessment(scope, result);
    if (analysis.readingIsFresh(reading)) {
      readings[channel.id] = { ...reading, scopeKey: JSON.stringify(scope) };
    }
    console.log(`${channel.id}: ${reading.score ?? reading.reason}`);
  } catch (error) {
    // API errors may include the credential used for the request.
    sourceAvailable = false;
    console.log(`Entry-index refresh stopped at ${channel.id}: ${error instanceof window.NR_LIVE.QuotaExhausted ? 'quota' : 'data source unavailable'}`);
    break;
  }
}

if (sourceAvailable && (quick || hasSearchCounts)) {
  for (const item of eligibleNiches) {
    if (item === first || item === other) continue;
    if (!await measureOpportunity(item)) break;
  }
}
console.log(`Entry index requested up to ${searchBudget - remaining} YouTube searches`);

const snapshot = JSON.stringify({ channels: readings, attempts, opportunities, opportunity_attempts: attemptsForNiches }, null, 2) + '\n';
await writeFile(temporary, snapshot, 'utf8');
await rename(temporary, output);
