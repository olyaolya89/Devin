/* Hypotheses from public catalogue videos and the December case-study method.
   A hypothesis only becomes a recommendation after a fresh, scoped measurement. */
(() => {
  const { allowedMarket, channelLanguage, discoveryIsFresh, nicheFor, topicConfirmed, words } = window.NR_CATALOGUE_TOOLS;
  const analysis = window.NR_NICHE_ANALYSIS;
  const DAY = 86400000;
  const MIN_RPM = 4;
  const VERSION = 4;
  const STOP = new Set(('the a an how why what if to in on at for from with into about is are was were and or of this that ' +
    'your you they we i me her him his she their them when then can will could would did do does most best all every more ' +
    'these those who whose where which its our their them his her get got never back there here than out now still just really life explained documentary full story episode part ever before afterward nobody thing things said got ' +
    'el la los las un una de del en por para que con y lo su le les des du der die das ein eine und im mit von ' +
    'os as do da dos das com uma um il gli che').split(' '));
  const DECEMBER = [
    ['pov_stories', 'Сценарии выживания в 2D-анимации', 'en', 'US', '2d_animation', ['animated survival scenarios', 'survive a city blackout', 'frozen city survival animation', 'survive trapped in a bunker']],
    ['tech', 'Китайские технологии на испанском', 'es', 'ES', 'stock_footage', ['tecnología china documental', 'inventos chinos tecnología', 'innovación tecnológica china', 'tecnología china de fábrica']],
    ['travel', 'Жизнь на удалённых островах', 'en', 'US', 'stock_footage', ['living on remote islands documentary', 'living on American islands', 'life on a remote Alaska island', 'how people live on isolated islands']],
    ['engineering', 'Инфраструктурные мегапроекты Австралии', 'en', 'AU', 'stock_footage', ['Australia infrastructure megaprojects', 'Australian engineering projects documentary', 'Australia building airport rail', 'Australia power infrastructure project']],
    ['history', 'Профессии и зарплаты в США в 1950–1980-х', 'en', 'US', 'stock_footage', ['American jobs in the 1970s', 'factory workers in 1960s America', 'what a salary bought in 1970s America', 'American trucking jobs in the 1970s']],
    ['aviation', 'Гражданская авиация Канады', 'en', 'CA', 'stock_footage', ['Canadian aviation history documentary', 'why Canadian airlines', 'remote airports northern Canada', 'Canadian aircraft aviation industry']],
    ['reviews', 'Китайский товар против премиального бренда', 'en', 'US', 'stock_footage', ['Chinese products challenge premium brands', 'Chinese alternatives to premium brands', 'Chinese espresso machine vs expensive brands', 'Chinese HiFi vs premium audio']],
  ];

  // One comparison group per topic. Every language has independent search terms and evidence.
  const comparisons = [
    ['tech', 'Китайские технологии', 'stock_footage', [
      ['es', 'ES', DECEMBER[1][5]],
      ['pt', 'PT', ['tecnologia chinesa', 'invenções chinesas', 'inovação tecnológica chinesa']],
      ['fr', 'FR', ['technologie chinoise', 'innovations chinoises', 'inventions chinoises']],
    ]],
    ['aviation', 'Авиакатастрофы · 3D-реконструкция', '3d_animation', [
      ['pt', 'PT', ['acidente aéreo', 'reconstituição 3d voo', 'desastre aéreo animação']],
      ['es', 'ES', ['accidente aéreo', 'reconstrucción 3d vuelo', 'desastre aéreo animación']],
      ['de', 'DE', ['Flugzeugabsturz Rekonstruktion', 'Flugzeugabsturz Animation', 'Flugunfall Rekonstruktion']],
      ['en', 'US', ['plane crash', 'air crash reconstruction', 'aviation accident animation']],
    ]],
  ];
  function languageCases() {
    return comparisons.flatMap(([niche, label, format, markets]) =>
      markets.map(([lang, country, queries]) => candidate(niche, label, lang, country, format, queries, 'case_study', null)));
  }

  const normalized = value => words(value).join(' ');
  const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const current = (value, days, now) => {
    const date = Date.parse(value);
    return Number.isFinite(date) && date <= now && now - date < days * DAY;
  };
  const channelTitle = (video) => video.title_original || video.title || '';
  const keyFor = ({ language, country, format, query }) => [language, country, format, normalized(query)].join('|');
  const wordsWithMeaning = text => words(text).filter(word => word.length > 2 && !/^\d+$/.test(word) && !STOP.has(word));
  const scopeFor = ({ language, country, format, query }) =>
    ({ niche: 'custom', language, country, format, query, minSeconds: Math.max(181,analysis.ENTRY_MIN_LENGTH) });

  function candidate(niche, label, language, country, format, queries, source, anchor) {
    const item = { niche, label, language, country, format, query: queries[0], queries, source, anchor };
    return { ...item, id: keyFor(item) };
  }

  function caseStudies() {
    return DECEMBER.map(([niche, label, language, country, format, queries]) =>
      candidate(niche, label, language, country, format, queries, 'case_study', null));
  }

  function seedChannels(channels, markets, now) {
    return channels.flatMap(channel => {
      const language = channelLanguage(channel);
      const format = channel.production_style;
      if (!channel.id || !discoveryIsFresh(channel, now) || !format || format === 'talking_head' || channel.is_faceless === false ||
          channel.made_for_kids === true || channel.stale || channel.graduated || channel.verified === false || !topicConfirmed(channel) ||
          !allowedMarket(markets, language, channel.country)) return [];
      const niche = nicheFor(channel);
      const model = analysis.analyseChannel(channel, now, analysis.ENTRY_MIN_LENGTH);
      if (!niche || !model.newcomer || !model.active || channel.history_limited ||
          Date.parse(channel.first_video_at) < now - 180 * DAY) return [];
      // A single breakout is a lead only. It never substitutes for the competitor sample.
      if (model.baseline == null || model.videos.length <= 3) {
        const first = model.videos.filter(v => now - v.time <= 30 * DAY && v.views >= 100000 &&
          model.subs != null && v.views >= 10 * model.subs).sort((a, b) => b.views - a.views)[0];
        if (first) return [{ channel, language, format, niche, hits: [first], first, model }];
        if (model.baseline == null) return [];
      }
      const hits = model.videos.filter(video => video.views >= 10000 && video.views >= 3 * model.baseline &&
        now - video.time <= 60 * DAY).sort((a, b) => b.views - a.views);
      if (!hits.length && model.recentMedian < Math.max(1000, 2 * (model.subs ?? Infinity))) return [];
      return [{ channel, language, format, niche, hits, model }];
    }).sort((a, b) => ((b.model.recentMedian || 0) - (a.model.recentMedian || 0))
      || (b.hits[0]?.views || 0) - (a.hits[0]?.views || 0) || a.channel.id.localeCompare(b.channel.id));
  }

  function catalogueCandidates(channels, markets, now) {
    const groups = new Map();
    const breakouts = [];
    for (const anchor of seedChannels(channels, markets, now)) {
      const { channel, language, format, niche } = anchor;
      if (anchor.first) {
        const video = anchor.first;
        const terms = [...new Set(wordsWithMeaning(video.title))];
        if (terms.length >= 2) {
          const phrase = terms.slice(0, 4).join(' ');
          breakouts.push(candidate(niche, channel.subniche_ru || phrase, language, channel.country, format,
            [...new Set([phrase, video.title.slice(0, 120)])], 'catalogue',
            { id: channel.id, title: channel.title, videoId: video.id, views: video.views, creators: 1, breakout: true }));
        }
        continue;
      }
      const subject = normalized(channel.subniche_ru?.split(', ')[0] || '');
      const group = [niche, language, channel.country, format, subject].join('|');
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(anchor);
    }

    const repeated = [...groups.values()].flatMap(anchors => {
      const phrases = new Map();
      for (const anchor of anchors.slice(0, 20)) {
        const sample = [...new Map([...anchor.hits.slice(0, 3), ...anchor.model.recent].map(v => [v.id, v])).values()];
        for (const video of sample) {
          const terms = wordsWithMeaning(video.title);
          for (let index = 0; index + 1 < terms.length; index++) {
            const phrase = terms.slice(index, index + 2).join(' ');
            if (!phrases.has(phrase)) phrases.set(phrase, new Map());
            phrases.get(phrase).set(video.id, { anchor, video });
          }
        }
      }
      const ranked = [...phrases].map(([phrase, videos]) => ({
        phrase, examples: [...videos.values()].sort((a, b) => b.video.views - a.video.views),
        creators: new Set([...videos.values()].map(item => item.anchor.channel.id)).size,
      })).filter(row => row.examples.length >= 2 && row.examples[0].video.views >= 10000)
        .sort((a, b) => b.creators - a.creators || b.examples[1].video.views - a.examples[1].video.views ||
          b.examples.length - a.examples.length || a.phrase.localeCompare(b.phrase));
      const selected = [];
      const usedSignals = new Set();
      for (const row of ranked) {
        const { anchor, video } = row.examples[0];
        if (usedSignals.has(anchor.channel.id) || selected.some(other => other.examples.some(example => example.video.id === video.id))) continue;
        selected.push(row);
        usedSignals.add(anchor.channel.id);
        if (selected.length >= 2) break;
      }
      return selected.map(({ phrase, examples, creators }) => {
        const { anchor: { channel, language, format, niche }, video } = examples[0];
        // Keep the search anchored to a concrete subject when a two-word pattern is generic.
        const related = examples.map(item => item.video.title.trim().split(/\s+/).slice(0, 12).join(' '));
        const relatedTerms = examples.slice(0, 3).map(example => wordsWithMeaning(example.video.title));
        const common = relatedTerms[0].find(term => !phrase.split(' ').includes(term) &&
          relatedTerms.slice(1).every(terms => terms.includes(term)));
        const variants = [...new Set([common ? phrase + ' ' + common : phrase, ...related])].slice(0, 4);
        const label = channel.subniche_ru ? channel.subniche_ru.split(', ')[0] + ' · ' + phrase : phrase;
        return candidate(niche, label, language, channel.country, format, variants,
          'catalogue', { id: channel.id, title: channel.title, videoId: video.id, views: video.views, creators });
      });
    });
    return [...breakouts, ...repeated];
  }

  function hypotheses(channels, markets, now = Date.now()) {
    const unique = new Map();
    for (const item of [...catalogueCandidates(channels, markets, now), ...languageCases(), ...caseStudies()]) {
      if (allowedMarket(markets, item.language, item.country)) unique.set(item.id, item);
    }
    return [...unique.values()].sort((a, b) => (b.anchor?.creators || 0) - (a.anchor?.creators || 0) ||
      (b.anchor?.views || 0) - (a.anchor?.views || 0));
  }

  function custom(query, { language, country, format }) {
    const clean = String(query || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!normalized(clean) || !language || !country || !format || format === 'talking_head') return null;
    return candidate('custom', clean, language, country, format, [clean], 'custom', null);
  }

  function inMarket(item, country, markets) {
    if (item.country === country || !allowedMarket(markets, item.language, country)) return null;
    return candidate(item.niche, item.label, item.language, country, item.format, item.queries, item.source, null);
  }

  function rpmEvidence(item, researched, known, rates, now = Date.now(), entered = {}, provider = {}) {
    const rivals = new Set(researched.map(channel => channel.id));
    const numbers = [];
    const counted = new Set();
    for (const channel of known) {
      if (!rivals.has(channel.id) || counted.has(channel.id) || channel.country !== item.country ||
          channelLanguage(channel) !== item.language || channel.production_style !== item.format ||
          channel.is_monetized === false || !['nexlev', 'youtube_analytics'].includes(channel.rpm_source) ||
          (channel.rpm_observed_at && !current(channel.rpm_observed_at, 90, now))) continue;
      const value = number(channel.rpm_long ?? channel.rpm);
      if (value == null) continue;
      counted.add(channel.id);
      numbers.push({ channelId: channel.id, value, kind: channel.rpm_source });
    }
    const labels = new Map(researched.map(channel => [channel.id, channel.title]));
    const merged = new Map(numbers.map(row => [row.channelId, row]));
    for (const id of rivals) {
      const prediction = Object.hasOwn(provider, id) ? provider[id] : null;
      if (!merged.has(id) && prediction?.kind === 'nexlev_video' && number(prediction.value) != null &&
          current(prediction.date, 90, now)) {
        merged.set(id, { channelId: id, value: prediction.value, kind: prediction.kind, videoId: prediction.videoId });
      }
      const row = Object.hasOwn(entered, id) ? entered[id] : null;
      if (!row || !['nexlev', 'youtube_analytics'].includes(row.kind) ||
          number(row.value) == null || !current(row.date, 90, now)) continue;
      merged.set(id, { channelId: id, value: row.value, kind: row.kind, entered: true });
    }
    const evidence = [...merged.values()].map(row => ({ ...row, title: labels.get(row.channelId) }))
      .sort((a, b) => a.value - b.value);
    const middle = Math.floor(evidence.length / 2);
    const observed = evidence.length
      ? (evidence[middle].value + evidence[Math.floor((evidence.length - 1) / 2)].value) / 2 : null;
    const region = rates?.country_to_region?.[item.country];
    const baseline = number(region && rates?.niches?.[item.niche]?.[region]);
    return { observed, baseline, count: evidence.length, evidence };
  }

  async function measure(item, { key, markets, channels, rates, inspectFormats }, progress) {
    const scope = scopeFor(item);
    const phrases = item.queries.slice(0, 3);
    const orders = ['viewCount', 'date'];
    const plan = orders.map(order => ({ query: phrases[0], order, region: scope.country, days: order === 'date' ? 30 : 180 }));
    for (const query of phrases.slice(1)) plan.push({ query, order: 'relevance', region: scope.country, days: 180 });
    const data = await window.NR_LIVE.researchNiche({
      key, ...scope, markets, plan, catalogue: channels, topic: scope.query,
      marketResearch: true, expectedNiche: item.niche, relatedQueries: ['case_study', 'tube'].includes(item.source) ? item.queries.slice(1) : [],
    }, progress);
    if (item.source==='tube') {
      data.channels=data.channels.filter(c=>c.id!==item.anchor.id);
    }
    if (inspectFormats && !data.stop && !data.truncated && !data.playlistFailures) {
      await inspectFormats(data.channels.filter(row => row.direct_match && !row.production_style));
    }
    const reading = analysis.entryAssessment(scope, data);
    const now = Date.parse(data.date);
    const sameFormat = data.channels.filter(channel => channel.production_style === item.format &&
      channel.country === item.country && channel.language === item.language);
    const rivals = sameFormat.filter(channel => channel.direct_match);
    const newSingleTitleChannels = sameFormat.filter(channel => !channel.direct_match && !channel.history_limited &&
      current(channel.first_public_at, 7, now)).length;
    const weeklyPressure = Number.isFinite(reading.weekly) ? reading.weekly + newSingleTitleChannels : null;
    const priorEntrants = rivals.filter(channel => {
      if (channel.history_limited || !channel.first_public_at) return false;
      const start = Math.min(...channel.videos.map(video => Date.parse(video.published_at)).filter(Number.isFinite));
      return start >= now - 28 * DAY && start < now - 7 * DAY;
    }).length;
    const recentTitles = sameFormat.flatMap(channel => (channel.videos || []).flatMap(video => {
      const text = channelTitle(video);
      const time = Date.parse(video.published_at);
      return text && time <= now && now - time < 7 * DAY ? [{ channelId: channel.id, title: text }] : [];
    }));
    const cloneChannels = new Set();
    for (let index = 0; index < recentTitles.length; index++) {
      const left = recentTitles[index];
      for (const right of recentTitles.slice(index + 1)) {
        if (left.channelId !== right.channelId && Math.min(
          window.NR_LIVE.titleOverlap(left.title, right.title), window.NR_LIVE.titleOverlap(right.title, left.title),
        ) >= 0.75) {
          cloneChannels.add(left.channelId);
          cloneChannels.add(right.channelId);
        }
      }
    }
    const recent = { growing: 0, comparable: 0 };
    for (const row of reading.entrants || []) {
      if (current(row.firstInNiche, 45, now)) {
        recent.comparable++;
        if (row.state === 'growing') recent.growing++;
      }
    }
    const rpm = rpmEvidence(item, rivals, channels, rates, now);
    const references = (reading.evidence || []).map(({ id, title, videoId, ordinary, state }) =>
      ({ id, title, videoId, ordinary, state }));
    if (!references.length && reading.entrants?.length>=2 && reading.entrants.length<=4) {
      for (const {id,title,ordinary,state} of reading.entrants) {
        const sample=rivals.find(c=>c.id===id)?.videos.filter(v=>v.views_available!==false &&
          v.duration_sec>180 && current(v.published_at,30,now) && now-Date.parse(v.published_at)>=7*DAY)
          .sort((a,b)=>Math.abs(a.views-ordinary)-Math.abs(b.views-ordinary))[0];
        if(sample)references.push({id,title,ordinary,state,videoId:sample.id});
      }
    }
    return {
      version: VERSION, item, date: data.date, reading, rpm, references, recent,
      samples: rivals.map(channel=>({
        id:channel.id,subs:channel.subs,first:channel.first_public_at,
        videos:channel.videos.filter(v=>v.views_available!==false && current(v.published_at,60,now))
          .sort((a,b)=>b.views-a.views).slice(0,5).map(v=>[v.id,channelTitle(v),v.views,v.published_at,v.duration_sec])
      })),
      independent: item.source==='tube', topical:data.channels.filter(c=>c.direct_match).length,
      orderedSearches:data.searches.map(s=>s.query),
      inspected: data.channels.filter(row => row.formatFromVideo).length,
      uncertain: data.channels.filter(row => row.direct_match && !row.production_style)
        .map(row => ({ id: row.id, title: row.title, video: row.videos[0]?.id })),
      checked: data.checkedChannels, eligible: data.eligibleChannels,
      hops: data.secondHopSearches || 0, searches: data.searches.length,
      cloneChannels: cloneChannels.size, recentTitles: recentTitles.length, weeklyPressure, priorEntrants,
      rivals: rivals.map(({ id, title }) => ({ id, title })),
      partial: Boolean(data.stop || data.truncated || data.playlistFailures),
    };
  }

  function status(result, now = Date.now()) {
    if (result?.version !== VERSION || !current(result.date, 7, now)) return 'stale';
    const { reading, rpm, partial, hops, cloneChannels, recentTitles, weeklyPressure } = result;
    // Sparse markets may not have five entrants. Require the whole small
    // cohort, two recent successes and a complete second-hop check instead.
    if (smallMarket(result)) {
      if (!(rpm.count >= 2) || !Number.isFinite(rpm.observed)) return 'rpm_unknown';
      return rpm.observed >= MIN_RPM && (rpm.evidence||[]).filter(x=>x.value>=MIN_RPM).length>=2 ? 'recommended' : 'rpm_low';
    }
    if (!partial && reading.score == null && hops > 0 && reading.growing >= 1 &&
        reading.comparable < 5 && weeklyPressure <= 5 && cloneChannels <= 4) return 'early';
    if (partial || !Number.isFinite(reading.score) || !Number.isFinite(weeklyPressure) ||
        hops < 1 || recentTitles < 5) return 'insufficient';
    if (weeklyPressure > 5 || cloneChannels > 4) return 'crowded';
    if (result.recent?.comparable >= 3 && result.recent.growing * 2 < result.recent.comparable) return 'cooling';
    if (result.item?.source === 'tube') {
      // The hit which triggered discovery cannot by itself demonstrate repeatability.
      const independent = (reading.entrants || []).filter(c => c.id !== result.item.anchor?.id);
      if (independent.length < 5) return 'insufficient';
      if (independent.filter(c => c.state === 'growing').length / independent.length < 0.6) return 'weak';
    }
    if (reading.score < 65 || reading.growing / reading.comparable < 0.6) return 'weak';
    if (!(rpm.count >= 2) || !Number.isFinite(rpm.observed)) return 'rpm_unknown';
    if (rpm.evidence && rpm.evidence.filter(row => row.value >= MIN_RPM).length < 2) return 'rpm_low';
    if (result.item?.source==='tube' && !result.independent) return 'insufficient';
    return rpm.observed >= MIN_RPM ? 'recommended' : 'rpm_low';
  }

  // A sparse or truncated search is never a low competition verdict.
  function lowCompetition(result,now=Date.now()){
    if(!result?.independent || !['recommended','rpm_unknown','rpm_low'].includes(status(result,now)))return false;
    if(smallMarket(result))return true;
    const {reading:r,recent}=result;
    return result.rivals.length<=10 && result.topical<=12 && result.weeklyPressure<=2 &&
      result.cloneChannels<=2 && recent.comparable>=2 && recent.growing>=2 &&
      recent.growing/recent.comparable>=0.6 && r.growing>=3;
  }
  function smallMarket(r){
    if (!r?.independent || r.partial!==false || !(r.hops>=1 && r.recentTitles>=6 &&
        r.weeklyPressure!=null && r.weeklyPressure<=2 && r.cloneChannels<=2 &&
        r.checked>=r.eligible && r.uncertain?.length===0 && r.topical<=4))return false;
    const ids=new Set(r.rivals.map(c=>c.id));
    if(ids.size<2 || ids.size>4 || ids.has(r.item.anchor?.id) || r.topical!==ids.size)return false;
    const rows=r.reading.entrants||[];
    return rows.length===ids.size && rows.every(x=>ids.delete(x.id)) &&
      rows.filter(x=>x.state==='growing').length/rows.length>=0.6 &&
      rows.filter(x=>x.state==='growing'&&current(x.firstInNiche,45,Date.parse(r.date))).length>=2;
  }
  function compactGroup(item){
    return !!item?.mined && item.sample.length>=2 && item.sample.length<=4 &&
      item.sample.filter(x=>x.strong && x.titles>=2).length>=2;
  }
  function priority(item){
    if(!item.mined)return item.rank;
    const successes=item.sample.filter(x=>x.strong).length;
    // Prefer replicated traction, discount noisy matches and a long tail of failed copies.
    return item.rank+Number(compactGroup(item))*3+Math.min(successes,3)*2-0.8*(item.sample.length-successes)
      -Number(successes<2)*4;
  }
  window.NR_OPPORTUNITIES = { lowCompetition,priority,compactGroup,smallMarket,
    MIN_RPM, caseStudies, languageCases, hypotheses, custom, inMarket, scopeFor, rpmEvidence, measure, status,
  };
})();

