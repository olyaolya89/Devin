import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../catalogue.js', import.meta.url), 'utf8'), { window });
const { words, makeSearchIndex, matches, snapshots, changeSeries, measuredChange,
  channelLanguage, marketKey, competitionFor, competitionEvidence, checkTopic, clusters, discoveryIsFresh, discoveryExpiresAt } = window.NR_CATALOGUE_TOOLS;
const markets = JSON.parse(readFileSync(new URL('../collector/markets.json', import.meta.url), 'utf8'));

const now = Date.parse('2026-12-12T12:00:00Z');
const boundary = { added_at: '2026-11-21T12:00:00Z', updated_at: '2026-12-12T11:00:00Z' };
assert.equal(discoveryExpiresAt(boundary), now);
assert(discoveryIsFresh(boundary, now));
assert(!discoveryIsFresh(boundary, now + 1));
assert(!discoveryIsFresh({ added_at: 'bad-date', updated_at: boundary.updated_at }, now));
assert(!discoveryIsFresh({ added_at: '2026-12-13' }, now));

const index = makeSearchIndex({
  id: 'UCexample',
  handle: '@café-examples',
  notes_ru: 'Заброшенные города и съёмка с дрона',
  videos: [{ title: 'The Underground City', title_original: 'Ciudad subterránea' }],
}, ['Инженерия'], ['История']);
assert(matches(index, words('ИСТОРИЯ заброшенные')));
assert(matches(index, words('@cafe-examples')));
assert(matches(index, words('съемка')));
assert(matches(index, words('ciudad subterranea')));
assert(matches(index, words('underground city')));
assert(!matches(index, words('город сады')));

const history = snapshots([
  ['2026-11-08', 110, 1700],
  ['2026-11-01', 100, 1000],
  ['2026-11-06', null, 1500],
  ['bad date', 0, 0],
  ['2026-11-09', 108, 1800],
  ['2026-11-09', 107, 1805],
]);
assert.deepEqual(JSON.parse(JSON.stringify(changeSeries(history, 'views', 7))), [
  ['2026-11-08', 100, 2], ['2026-11-09', 105, 1],
]);
assert.deepEqual(JSON.parse(JSON.stringify(changeSeries(history, 'subs', 7))), [
  ['2026-11-09', -3, 1],
]);
assert.equal(measuredChange(history, 'views', 7, Date.parse('2026-11-09')), null);
assert.equal(measuredChange(history, 'views', 8, Date.parse('2026-11-09')), 805);
assert.equal(measuredChange(history, 'views', 8, Date.parse('2026-11-14')), null);
assert.equal(changeSeries(snapshots([['2026-11-09', 107, 1805]]), 'views', 30).length, 0);

const english = { niche: 'engineering', niche_ai: 'engineering', verified: true, style_group: 'live', language: 'en-GB', country: 'GB' };
const portuguese = { ...english, language: 'en', audio_language: 'pt-PT', languages: ['en', 'pt'], country: 'PT' };
assert.equal(channelLanguage(portuguese), 'pt');
assert.equal(marketKey(english, markets), 'engineering|en');
assert.equal(marketKey(portuguese, markets), 'engineering|pt');
assert.equal(marketKey({ ...portuguese, country: 'BR' }, markets), null);
assert.equal(marketKey({ ...english, country: null }, markets), null);
assert.equal(marketKey({ ...english, language_source: 'query_fallback' }, markets), null);
assert.equal(competitionFor({ ...english, competition: { index: 0 } }), null);
const today = Date.parse('2026-11-27T12:00:00Z');
const oldReading = { index: 0, language: 'en', language_verified: true, market_verified: true, region_code: 'GB' };
const measured = {
  ...oldReading, method_version: 2, niche: 'engineering', checked_at: '2026-11-26',
  queries: ['container ships', 'ship propellers'], videos_seen: 12, related_videos: 6, rival_channels: 3, index: 20,
};
const current = { ...english, videos: [{ published_at: '2026-11-21' }], competition: measured };
assert.equal(competitionFor({ ...english, competition: oldReading }, today), null);
assert.equal(competitionFor(current, today).index, 20);
assert.equal(competitionFor({ ...current, competition: { ...measured, niche: 'aviation' } }, today), null);
assert.equal(competitionFor(current, today + 31 * 86400000), null);
const oneQuery = { ...current, competition: { ...measured, queries: ['container ships'], index: 0 } };
assert.equal(competitionEvidence(oneQuery, today).queries.length, 1);
assert.equal(competitionFor(oneQuery, today), null);

const previous = {
  niche: 'finance', niche_ai: 'finance', verified: true, rpm: 14, rpm_source: 'baseline',
  videos: ['The First 150 Years of Christianity', 'Early Church Explained', 'Theology of the Nicene Creed',
    'What it was like to be an early Christian'].map(title => ({ title })),
};
const corrected = checkTopic(previous);
assert.equal(corrected.niche, 'religion');
assert.equal(corrected.rpm, undefined);
assert.equal(corrected.niche_ai, undefined);
const otherFinance = checkTopic({ ...previous, videos: ['Retirement planning', 'Personal Finance', 'How to invest', 'Bible Stories'].map(title => ({ title })) });
assert.equal(otherFinance.niche, 'finance');
assert.equal(otherFinance.rpm, 14);
const asTitles = titles => titles.map(title => ({ title, duration_sec: 1500 }));
const wrongPropertyTag = { niche: 'real_estate', niche_ai: 'real_estate', verified: true,
  subniche_ru: 'Недвижимость и дома', rpm_source: 'baseline', rpm: 9 };
const romanticStories = checkTopic({ ...wrongPropertyTag, videos: asTitles([
  'Escapó de un matrimonio obligado y el joven conde se enamoró de ella',
  'La institutriz llegó por trabajo pero él se casó con ella',
  'Ella salió a la calle sin saber que era la dueña de la mansión',
  'Su esposa tuvo que servir a su amante sin saber la condición del testamento',
  'La viuda no le tenía miedo al duque y él enloqueció por ella',
  'La duquesa contó su secreto y ella escapó',
]) });
assert.equal(romanticStories.niche, 'pov_stories');
assert.equal(romanticStories.subniche_ru, 'Исторические мелодрамы о браке и аристократии');
assert.equal(romanticStories.rpm, undefined);
assert.equal(window.NR_CATALOGUE_TOOLS.topicConfirmed(romanticStories), true);
const realProperty = checkTopic({ ...wrongPropertyTag, videos: asTitles([
  'Casas baratas con terreno en venta en España', 'Cómo comprar una vivienda sin hipoteca',
  'Precios de vivienda y costes de alquiler en Valencia', 'Mercado inmobiliario de Madrid',
]) });
assert.equal(realProperty.niche, 'real_estate');
assert.equal(realProperty.rpm, 9);
const ambiguous = checkTopic({ ...wrongPropertyTag, videos: asTitles([
  'La casa de los abuelos', 'Visitamos el pueblo', 'El castillo y sus jardines', 'La historia de la mansión',
]) });
assert.equal(ambiguous.niche, 'other');
assert.equal(ambiguous.subniche_ru, '');
assert.equal(window.NR_CATALOGUE_TOOLS.topicConfirmed(ambiguous), false);

const groups = clusters([english, portuguese, { ...portuguese, country: 'BR' }], markets);
assert.equal(groups['engineering|live|en'].n, 1);
assert.equal(groups['engineering|live|pt'].n, 1);
console.log('Catalogue search, historical changes, languages, and markets passed');
