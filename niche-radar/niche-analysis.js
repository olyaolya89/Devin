(() => {
  const DAY = 86400000;
  const WEEK = 7 * DAY;
  const NEWCOMER_DAYS = 180;
  const MIN_RECENT_VIDEOS = 3;
  const TRACTION_VIEWS = 1000;
  const HIT_VIEWS = 100000;
  const ENTRY_VERSION = 1;
  const ENTRY_MIN_VIDEOS = 3;
  const ENTRY_MIN_NEWCOMERS = 5;
  const ENTRY_MIN_LENGTH = 180;
  const ENTRY_TTL = WEEK;
  const MAX_EVIDENCE_AGE = 30;
  const { words } = window.NR_CATALOGUE_TOOLS;
  const STOP = new Set('the a an of in to for how why what with from was are is this that and or you your el la los las un una de del en por para que con y le les une des du et der die das ein eine und mit von il lo gli che em com uma os as do da um og och en ett'.split(' '));

  function median(values) {
    if (!values.length) return null;
    const ordered = values.slice().sort((a, b) => a - b);
    return (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2;
  }

  const avg = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const latest = (a, b) => b.time - a.time;
  const byViews = (a, b) => (b.views ?? -1) - (a.views ?? -1) || latest(a, b);
  const hasViews = video => Number.isFinite(video.views);
  const validNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const ageDays = (now, then) => Math.floor((now - then) / DAY);
  const titleOf = video => video.title_original || video.title;
  const within = (time, from, to) => time >= from && time < to;

  function collectVideos(channel, now, minSeconds) {
    const seen = new Set();
    return (channel.videos || []).flatMap(video => {
      const time = Date.parse(video.published_at);
      if (!video.id || seen.has(video.id) || !Number.isFinite(time) || time > now) return [];
      seen.add(video.id);
      const duration = validNumber(video.duration_sec);
      if (minSeconds && (duration == null || duration < minSeconds)) return [];
      return [{
        id: video.id, title: titleOf(video) || 'Без названия', thumbnail: video.thumbnail,
        publishedAt: video.published_at, time, duration,
        views: video.views_available === false ? null : validNumber(video.views),
        channelId: channel.id, channelTitle: channel.title, country: channel.country,
      }];
    }).sort(latest);
  }

  function analyseChannel(channel, now, minSeconds = 0) {
    const videos = collectVideos(channel, now, minSeconds);
    const earliest = videos.at(-1)?.time ?? null;
    const recent = videos.filter(video => hasViews(video) && ageDays(now, video.time) >= 7 && ageDays(now, video.time) <= 45).slice(0, 10);
    const recentMedian = median(recent.map(video => video.views));
    const mature = videos.filter(video => hasViews(video) && ageDays(now, video.time) >= 7);
    const baseline = mature.length >= 3 ? median(mature.map(video => video.views)) : null;
    const active = videos.some(video => ageDays(now, video.time) < 30);
    const status = !active ? 'inactive' : recent.length < MIN_RECENT_VIDEOS ? 'unknown'
      : recentMedian >= TRACTION_VIEWS ? 'traction' : 'low';
    return {
      id: channel.id, title: channel.title, country: channel.country, subs: validNumber(channel.subs),
      totalVideos: validNumber(channel.videos_count), totalViews: validNumber(channel.total_views),
      videos, earliest, newcomer: earliest != null && ageDays(now, earliest) < NEWCOMER_DAYS,
      active, status, recent, recentMedian, baseline,
      medianViews: median(videos.filter(hasViews).map(video => video.views)),
      best: videos.filter(hasViews).sort(byViews)[0] || null,
      measuredAt: channel.updated_at || null, historyLimited: channel.history_limited === true,
    };
  }

  function entryPoints({ growing, comparable, ordinary, weekly }) {
    const clamp = value => Math.min(1, Math.max(0, value));
    const share = growing / comparable;
    const growth = 65 * clamp((share - 0.12) / 0.75);
    const demand = 20 * clamp(Math.log1p(ordinary / 1000) / Math.log(21));
    const pressure = 15 * (1 - clamp(weekly / 10));
    const cap = share < 0.4 ? 44 : share < 0.6 || growing < 2 || weekly >= 10 ? 64 : 100;
    return { score: Math.min(cap, Math.round(growth + demand + pressure)), growth, demand, pressure, cap };
  }

  function entryAssessment(scope, source) {
    const result = { version: ENTRY_VERSION, score: null, date: source?.date || null };
    if (!scope.country || (!scope.query && !scope.anchorId) || !scope.format) {
      return { ...result, reason: 'Укажите поднишу, формат и одну страну для расчёта индекса.' };
    }
    if (scope.minSeconds < ENTRY_MIN_LENGTH) {
      return { ...result, reason: 'Для индекса выберите ролики от 3 минут.' };
    }
    if (!source) return { ...result, reason: 'Соберите свежий разбор прямых конкурентов.' };
    const searches = (source.searches || []).filter(step => step.region === scope.country);
    const queries = new Set(searches.map(step => words(step.query).join(' ')).filter(Boolean));
    if (source.stop || source.truncated || source.playlistFailures > 0) {
      return { ...result, reason: 'Сбор завершился частично. Нужен полный замер.' };
    }
    if (queries.size < 3 || !searches.some(step => step.order === 'date')) {
      return { ...result, reason: 'Нужно три разных запроса, включая поиск свежих публикаций.' };
    }
    const now = Date.parse(result.date);
    if (!Number.isFinite(now)) return { ...result, reason: 'Дата замера отсутствует.' };
    const seen = new Set();
    let unknownFormat = 0;
    const rows = source.channels.flatMap(channel => {
      if (!channel.id || seen.has(channel.id) || channel.country !== scope.country || channel.language !== scope.language) return [];
      seen.add(channel.id);
      if (channel.direct_match !== true) return [];
      if (!channel.production_style) unknownFormat++;
      if (channel.production_style !== scope.format) return [];
      const videos = collectVideos(channel, now, scope.minSeconds);
      const nicheStart = videos.at(-1)?.time ?? null;
      const publicStart = Date.parse(channel.first_public_at || '');
      const active = videos.some(video => now - video.time < 30 * DAY);
      const ageKnown = !channel.history_limited && Number.isFinite(publicStart) && publicStart <= now;
      const recent = videos.filter(video => hasViews(video) && ageDays(now, video.time) >= 7 && ageDays(now, video.time) <= MAX_EVIDENCE_AGE);
      const ordinary = recent.length >= ENTRY_MIN_VIDEOS ? median(recent.map(video => video.views)) : null;
      const subs = validNumber(channel.subs);
      const state = ordinary == null || subs == null ? 'unknown'
        : channel.consistent !== false && ordinary >= TRACTION_VIEWS && ordinary >= 2 * subs ? 'growing' : 'low';
      return [{ channel, nicheStart, active, ageKnown, newcomer: ageKnown && now - publicStart <= NEWCOMER_DAYS * DAY, ordinary, state, recent }];
    });
    const newcomers = rows.filter(row => row.active && row.newcomer);
    const comparable = newcomers.filter(row => row.state !== 'unknown');
    const growing = comparable.filter(row => row.state === 'growing');
    const unknown = rows.filter(row => row.active && !row.ageKnown).length + newcomers.length - comparable.length;
    const weekly = rows.filter(row => row.ageKnown && row.nicheStart != null && now - row.nicheStart < WEEK).length;
    const entrants = comparable.map(row => ({
      id: row.channel.id, title: row.channel.title, state: row.state, ordinary: row.ordinary,
      firstInNiche: new Date(row.nicheStart).toISOString(),
    })).sort((a, b) => b.firstInNiche.localeCompare(a.firstInNiche));
    const stats = { entrants, rivals: rows.length, growing: growing.length, comparable: comparable.length, unknown, unknownFormat, weekly };
    if (unknownFormat && rows.length / (rows.length + unknownFormat) < 0.7) {
      return { ...result, ...stats, reason: 'У слишком многих сопоставимых по теме каналов формат не установлен.' };
    }
    if (comparable.length < ENTRY_MIN_NEWCOMERS || comparable.length / (comparable.length + unknown) < 0.7) {
      return { ...result, ...stats, reason: 'Нужно минимум пять сопоставимых новичков и данные по 70% активной выборки.' };
    }
    const ordinary = median(comparable.map(row => row.ordinary));
    const evidence = ['growing', 'low'].flatMap(state => comparable.filter(row => row.state === state)
      .sort((a, b) => b.ordinary - a.ordinary).slice(0, 3).map(row => {
        const sample = row.recent.slice().sort((a, b) => Math.abs(a.views - row.ordinary) - Math.abs(b.views - row.ordinary))[0];
        return { id: row.channel.id, title: row.channel.title, state, ordinary: row.ordinary,
          firstPublic: row.channel.first_public_at, firstInNiche: new Date(row.nicheStart).toISOString(), videoId: sample.id };
      }));
    return { ...result, ...stats, ...entryPoints({ ...stats, ordinary }), ordinary, evidence, reason: '' };
  }

  function readingIsFresh(reading, now = Date.now()) {
    const measured = Date.parse(reading?.date);
    return reading?.version === ENTRY_VERSION && Number.isFinite(reading.score)
      && measured <= now && now - measured < ENTRY_TTL;
  }

  const entryLabel = score => score >= 80 ? ['Сильные сигналы', 'badge-green']
    : score >= 65 ? ['Хорошие сигналы', 'badge-blue'] : score >= 45 ? ['Вход с отстройкой', 'badge-amber'] : ['Слабые сигналы', 'badge-red'];

  function channelScope(channel) {
    const catalogue = window.NR_CATALOGUE_TOOLS;
    return {
      niche: catalogue.nicheFor(channel), language: catalogue.channelLanguage(channel), country: channel.country || '',
      query: '', minSeconds: ENTRY_MIN_LENGTH, anchorId: channel.id, format: channel.production_style || '',
    };
  }

  function repeatedPhrases(videos, max = 8) {
    const byPhrase = new Map();
    for (const video of videos) {
      const tokens = words(video.title).map(token => /^\d+$/.test(token) ? '#' : token);
      const seen = new Set();
      for (let size = 2; size <= 4; size++) {
        for (let i = 0; i + size <= tokens.length; i++) {
          const group = tokens.slice(i, i + size);
          if (group.filter(token => token.length >= 3 && !STOP.has(token)).length < 2) continue;
          const phrase = group.join(' ');
          if (seen.has(phrase)) continue;
          seen.add(phrase);
          if (!byPhrase.has(phrase)) byPhrase.set(phrase, []);
          byPhrase.get(phrase).push(video);
        }
      }
    }
    const ranked = [...byPhrase].map(([phrase, matched]) => ({
      phrase, videos: matched, channels: new Set(matched.map(video => video.channelId)).size,
      median: median(matched.filter(hasViews).map(video => video.views)),
    })).filter(item => item.channels >= 2)
      .sort((a, b) => b.channels - a.channels || b.videos.length - a.videos.length || b.phrase.length - a.phrase.length);
    const result = [];
    for (const item of ranked) {
      if (result.length === max) break;
      if (result.some(previous => previous.videos.length === item.videos.length && previous.phrase.includes(item.phrase))) continue;
      result.push(item);
    }
    return result;
  }

  function packaging(videos, now) {
    const comparable = videos.filter(video => hasViews(video) && within(now - video.time, WEEK, 46 * DAY));
    const features = [
      ['Число в названии', video => /\p{N}/u.test(video.title)],
      ['Вопросительный знак', video => /[?¿？]/.test(video.title)],
      ['Двоеточие или тире', video => /[:：—–]/.test(video.title)],
      ['Название от 70 знаков', video => [...video.title].length >= 70],
    ].map(([name, match]) => {
      const yes = comparable.filter(match);
      const no = comparable.filter(video => !match(video));
      return { name, yes, no, medianYes: median(yes.map(video => video.views)), medianNo: median(no.map(video => video.views)) };
    });
    return { comparable, comparableMedian: median(comparable.map(video => video.views)), features, phrases: repeatedPhrases(videos.filter(hasViews)) };
  }

  function build(channels, { now = Date.now(), minSeconds = 0 } = {}) {
    const unique = new Map(channels.filter(channel => channel.id).map(channel => [channel.id, channel]));
    const usedVideos = new Set();
    const rows = [...unique.values()].map(channel => {
      const videos = (channel.videos || []).filter(video => {
        if (usedVideos.has(video.id)) return false;
        usedVideos.add(video.id);
        return true;
      });
      return analyseChannel({ ...channel, videos }, now, minSeconds);
    }).filter(channel => channel.videos.length);
    rows.sort((a, b) => (b.recentMedian ?? -1) - (a.recentMedian ?? -1) || (b.best?.views ?? -1) - (a.best?.views ?? -1));
    const newcomers = rows.filter(row => row.newcomer);
    const videos = rows.flatMap(row => row.videos).sort(latest);
    const measured = videos.filter(hasViews);
    const hits = measured.filter(video => video.views >= HIT_VIEWS).sort(byViews);
    const eligible = rows.flatMap(row => row.baseline > 0
      ? row.videos.filter(video => hasViews(video) && ageDays(now, video.time) >= 7)
        .map(video => ({ video, ratio: video.views / row.baseline })) : []);
    const outliers = eligible.filter(item => item.ratio >= 2);
    const week = videos.filter(video => within(video.time, now - WEEK, now + 1));
    const month = videos.filter(video => within(video.time, now - 30 * DAY, now + 1));
    const traction = newcomers.filter(row => row.status === 'traction');
    const low = newcomers.filter(row => row.status === 'low');
    const durations = videos.map(video => video.duration).filter(duration => duration > 0);
    const sourceDates = rows.map(row => Date.parse(row.measuredAt)).filter(Number.isFinite).sort((a, b) => a - b);
    const references = rows.filter(row => row.best);
    const highest = references.slice().sort((a, b) => byViews(a.best, b.best))[0];
    const leaders = [...new Set([references[0], highest, references[1]].filter(Boolean))].slice(0, 2);
    return {
      now, rows, newcomers, traction, low, videos, measured, hits, outliers, week, month,
      leaders,
      topVideos: measured.slice().sort(byViews).slice(0, 12),
      sourceDates, packaging: packaging(videos, now),
      summary: {
        views: measured.length ? measured.reduce((sum, video) => sum + video.views, 0) : null,
        median: median(measured.map(video => video.views)),
        meanDuration: avg(durations), durationCount: durations.length,
        outlierCount: outliers.length, outlierEligible: eligible.length,
        weekChannels: new Set(week.map(video => video.channelId)).size,
        hitsChannels: new Set(hits.map(video => video.channelId)).size,
        observedNewWeek: newcomers.filter(row => row.earliest >= now - WEEK).length,
        comparableNewcomers: traction.length + low.length,
        missingRecent: newcomers.length - traction.length - low.length,
        medianCadence: median(rows.filter(row => row.earliest <= now - 30 * DAY)
          .map(row => row.videos.filter(video => within(video.time, now - 30 * DAY, now + 1)).length)),
      },
    };
  }

  function timeline(model, span, count, metric) {
    const end = model.now + 1;
    return Array.from({ length: count }, (_, index) => {
      const from = end - (count - index) * span * DAY;
      const to = from + span * DAY;
      const videos = model.videos.filter(video => within(video.time, from, to));
      const first = model.newcomers.filter(row => within(row.earliest, from, to));
      const traction = first.filter(row => row.status === 'traction').length;
      const stats = {
        entrants: first.length, uploads: videos.length, active: new Set(videos.map(video => video.channelId)).size,
        median: median(videos.filter(hasViews).map(video => video.views)),
        hits: videos.filter(video => video.views != null && video.views >= HIT_VIEWS).length,
      };
      return { from, to, value: stats[metric], traction: metric === 'entrants' ? traction : 0 };
    });
  }

  function queryPlan({ query, label, seeds = [], channels = [], regions = [], limit = 6, language, focused = false }) {
    const scoped = query?.trim();
    const unique = new Set();
    const samples = channels.flatMap(channel => (channel.videos || []).slice().sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, focused ? 8 : 1))
      .sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
    const hits = samples.slice(0, 30).flatMap(video => {
      const title = titleOf(video);
      const compact = title?.trim().split(/\s+/).slice(0, 8).join(' ');
      const westernQuery = language !== 'ja' && language !== 'ko';
      return compact && (!westernQuery || words(compact).length >= 3) ? [compact] : [];
    });
    const candidates = scoped ? [scoped, ...hits] : focused ? hits : [...seeds.slice(0, 3), ...hits, ...seeds.slice(3), label];
    const phrases = candidates.filter(candidate => {
      const normalized = words(candidate).join(' ');
      if (!normalized || unique.has(normalized)) return false;
      unique.add(normalized);
      return true;
    });
    if (!phrases.length || !regions.length) return [];
    const searches = [];
    const max = Math.min(limit, Math.max(regions.length, (phrases.length + 1)));
    for (let index = 0; index < max; index++) {
      const queryIndex = index < 2 ? 0 : (index - 1) % phrases.length;
      searches.push({
        query: phrases[queryIndex],
        region: regions[index % regions.length],
        order: ['relevance', 'date', 'viewCount'][index % 3],
        days: index % 3 === 1 ? 90 : 180,
      });
    }
    return searches;
  }

  window.NR_NICHE_ANALYSIS = { build, timeline, analyseChannel, queryPlan, entryAssessment, entryPoints, entryLabel, channelScope,
    readingIsFresh, ENTRY_MIN_LENGTH, HIT_VIEWS, TRACTION_VIEWS, MIN_RECENT_VIDEOS };
})();
