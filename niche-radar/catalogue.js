(() => {
  const DAY = 86400000;
  const DISCOVERY_WINDOW = 21 * DAY;
  const discoveryExpiresAt = ({ added_at }) => Date.parse(added_at) + DISCOVERY_WINDOW;
  const discoveryIsFresh = (record, now = Date.now()) => {
    const expires = discoveryExpiresAt(record);
    return expires >= now && expires - DISCOVERY_WINDOW <= now;
  };
  const normalize = value => String(value ?? '').normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase().replace(/ё/g, 'е');
  const words = value => normalize(value).match(/[\p{L}\p{N}]+/gu) || [];
  const languageCode = value => {
    const code = String(value || '').trim().toLowerCase().split(/[-_]/, 1)[0];
    if (code === 'nb' || code === 'nn') return 'no';
    return /^[a-z]{2,3}$/.test(code) && !['und', 'mul', 'zxx'].includes(code) ? code : '';
  };
  const channelLanguage = channel => languageCode(channel.audio_language)
    || (channel.language_source !== 'query_fallback' ? languageCode(channel.language) : '');
  const videoLanguage = snippet => languageCode(snippet.defaultAudioLanguage) || languageCode(snippet.defaultLanguage);
  const COMPETITION_METHOD = 2;
  const CHRISTIAN_STORY = 'UCK44H7LgmSSiQdehlxBGwRg';
  const CHRISTIAN_HISTORY = /\b(?:christian(?:s|ity)?|church histor(?:y|ies)|early church|church fathers|theolog(?:y|ical)|bible|biblical|nicene|reformation|trinity|jesus christ|cristianismo|cristiandad|iglesia primitiva|igreja primitiva|teologia|jesus cristo|cristo|christianisme|christentum|fruhe kirche|jesus christus)\b/i;
  const FINANCIAL_TOPIC = /\b(?:retire(?:ment|e|es)?|pensions?|401k|ira contributions?|social security|tax(?:es|ation)?|personal finances?|invest(?:ments?|ing)?|savings|budgeting|mortgages?|jubilacion|aposentadoria|finanzas personales|financas pessoais|hipotecas?|inversiones|investimentos|retraite|altersvorsorge|rente|geldanlage)\b/i;

  const PROPERTY = /\b(?:real estate|property market|housing market|home prices|housing costs|mortgages?|foreclosures?|house tour|home tour|land for sale|housing affordability|affordable housing|bien(?:es)? raices|mercado inmobiliario|precio(?:s)? de (?:la )?vivienda|agentes? inmobiliari[oa]s?|hipotecas?|alquiler(?:es)? (?:de|en)|viviendas? asequibles?|mercado imobiliario|imoveis|imobiliaria|financiamento imobiliario|march(?:e|es) immobiliers?|immobilier|immobilienmarkt|wohnungspreise)\b/i;
  const HOME = /\b(?:houses?|homes?|land|properties|acreage|farmhouses?|mansions?|apartments?|casas?|viviendas?|pisos?|terrenos?|departamentos?|moradias?|apartamentos?|logements?|maisons?|wohnungen|hauser|haus)\b/i;
  const TRANSACTION = /\b(?:for (?:sale|rent)|buy(?:ing)?|rent(?:ing)?|listing(?:s)?|auction(?:s)?|costs?|prices?|en venta|a la venta|comprar|venta de|tasacion|alquilar|financiar|muy barat[oa]s?|barat[oa]s?|a venda|comprar|alugar|barat[oa]s?|a vendre|acheter|prix|kaufen|mieten|verkauf)\b/i;
  const ROMANCE = /\b(?:matrimonio|cas(?:ar|arse|arsele|aron|ada)|se caso|espos[oa]s?|novi[oa]s?|boda|enamor\w+|amante|amor|lazo|marri(?:age|ed|es)|wed(?:ding|ded|s)?|bride|wife|husband|romance|casamento|esposa|noiva|enamorada|mariage|epouse)\b/i;
  const PERIOD = /\b(?:duques?[ae]?s?|condes?|condesas?|joven conde|marques(?:a|es|as)?|baron(?:esa)?|institutriz|gouvernante|duke|duchess|earl|countess|governess|viscount|duque|duquesa|conde|condessa|duc|duchesse)\b/i;
  const STORY = /\b(?:ella|el hombre|le oblig\w+|la oblig\w+|sin saber|nunca esper\w+|por envidia|escap\w+|enloqueci\w+|era su|no sabia que|nadie imagino|le pidio|susurr\w+|por ella|por el|relatos?|novela|cuento|stories|story|relat\w+|fiction|he never|she never|historias?)\b/i;
  const FICTION = /\b(?:mansion embrujada|casa embrujada|haunted (?:house|mansion)|cuento de terror|relatos? de terror|historias? de terror|novela romantica)\b/i;
  const topicCache = new WeakMap();

  const isPropertyTopic = text => {
    const title = normalize(text);
    return !FICTION.test(title) && (PROPERTY.test(title) || HOME.test(title) && TRANSACTION.test(title));
  };

  function topicSignals(channel) {
    const titles = [...new Set((channel.videos || [])
      .filter(video => !Number.isFinite(video.duration_sec) || video.duration_sec >= 90)
      .map(video => normalize(video.title_original || video.title))
      .filter(Boolean))].slice(0, 15);
    let romance = 0, period = 0, property = 0;
    for (const title of titles) {
      const romanticStory = STORY.test(title) && (ROMANCE.test(title) || PERIOD.test(title));
      if (romanticStory) romance++;
      if (romanticStory && PERIOD.test(title)) period++;
      if (!romanticStory && isPropertyTopic(title)) property++;
    }
    const majority = Math.max(3, Math.floor(titles.length / 2) + 1);
    if (romance >= majority && romance > property) {
      return { niche: 'pov_stories', nicheLabel: 'Сюжетные истории',
        label: period >= 2 ? 'Исторические мелодрамы о браке и аристократии' : 'Романтические истории об отношениях' };
    }
    if (property >= majority && property > romance) {
      return { niche: 'real_estate', nicheLabel: 'Недвижимость', label: 'Жильё и рынок недвижимости' };
    }
    return null;
  }

  function topicCorrection(channel) {
    if (topicCache.has(channel)) return topicCache.get(channel);
    const proposed = channel.niche_ai || channel.topic_proposed_niche || channel.niche;
    let correction = null;
    if (channel.id === CHRISTIAN_STORY) {
      correction = { niche: 'religion', label: 'История христианства и богословие', source: 'public-review' };
    } else {
      const signal = topicSignals(channel);
      if (signal && (signal.niche === 'pov_stories' || !channel.verified || ['other', 'real_estate', 'pov_stories'].includes(proposed))) {
        correction = { ...signal, source: 'video-titles' };
      } else if (proposed === 'real_estate') {
        correction = { niche: 'other', nicheLabel: 'Тема уточняется', label: '', source: 'unconfirmed' };
      } else if (['finance', 'nostalgia_finance'].includes(proposed)) {
        const titles = [...new Set((channel.videos || []).map(video => normalize(video.title_original || video.title)).filter(Boolean))];
        const religious = titles.filter(title => CHRISTIAN_HISTORY.test(title)).length;
        const financial = titles.filter(title => FINANCIAL_TOPIC.test(title)).length;
        if (religious >= 3 && religious * 2 > titles.length && financial * 4 < titles.length) {
          correction = { niche: 'religion', label: 'Религия', source: 'video-titles' };
        }
      }
    }
    topicCache.set(channel, correction);
    return correction;
  }

  const nicheFor = channel => topicCorrection(channel)?.niche || channel.niche_ai || channel.niche || '';
  function topicConfirmed(channel) {
    const correction = topicCorrection(channel);
    if (correction) return correction.source !== 'unconfirmed';
    return Boolean(['public-review', 'video-titles'].includes(channel.topic_source) ||
      channel.verified === true && channel.niche_ai && channel.niche_ai !== 'other');
  }

  function checkTopic(channel) {
    // Daily metadata refresh may replace the primary format with a keyword guess.
    const watched = channel.notes_source === 'gemini+video' && channel.production_styles?.[0];
    if (watched && watched !== channel.production_style) {
      channel = { ...channel, production_style: watched, style_ru: '' };
    }
    const correction = topicCorrection(channel);
    if (!correction && (topicConfirmed(channel) || channel.rpm_source !== 'baseline')) return channel;
    const checked = { ...channel };
    if (correction) {
      const oldNiche = channel.niche_ai || channel.niche;
      checked.niche = correction.niche;
      checked.niche_ru = correction.nicheLabel || 'Религия';
      checked.topic_source = correction.source;
      checked.topic_proposed_niche = channel.topic_proposed_niche || oldNiche;
      checked.subniche_ru = correction.source === 'unconfirmed' ? '' :
        correction.niche === oldNiche && channel.subniche_ru ? channel.subniche_ru : correction.label;
      if (correction.niche !== oldNiche || correction.source === 'unconfirmed') {
        for (const key of ['niche_ai', 'niche_ai_ru', 'notes_ru', 'description_ru', 'categories', 'tags', '_sub']) {
          delete checked[key];
        }
      }
    }
    if (channel.rpm_source === 'baseline' && (!topicConfirmed(checked) || (channel.niche_ai || channel.niche) !== checked.niche) ||
        correction && !channel.rpm_source) {
      for (const key of ['rpm', 'rpm_short', 'rpm_long', 'monthly_income_est']) delete checked[key];
    }
    return checked;
  }

  function competitionEvidence(channel, now = Date.now()) {
    const language = channelLanguage(channel);
    const reading = channel.competition;
    const measured = Date.parse(reading?.checked_at || '');
    return language && reading?.method_version === COMPETITION_METHOD
      && reading.niche === nicheFor(channel) && reading.language === language && reading.market_verified === true
      && reading.language_verified === true && reading.region_code === channel.country
      && Number.isFinite(measured) && now - measured <= 30 * DAY && measured <= now ? reading : null;
  }

  function competitionCoverage({ queries = [], videos_seen, related_videos, rival_channels }) {
    return Array.isArray(queries) && new Set(queries).size >= 2 && videos_seen >= 12 && related_videos >= 6 && rival_channels >= 3;
  }

  const competitionFor = (channel, now) => {
    const reading = competitionEvidence(channel, now);
    return reading && competitionCoverage(reading) && Number.isFinite(reading.index) ? reading : null;
  };

  const marketKey = (channel, markets) => {
    const language = channelLanguage(channel);
    const niche = nicheFor(channel);
    return niche && allowedMarket(markets, language, channel.country) ? `${niche}|${language}` : null;
  };
  const allowedMarket = (markets, language, country) =>
    Boolean(markets?.[languageCode(language)]?.includes(String(country || '').trim().toUpperCase()));
  const clusterKey = (channel, markets) => {
    const market = marketKey(channel, markets);
    return market ? [nicheFor(channel), channel.style_group || '', channelLanguage(channel)].join('|') : null;
  };

  function clusters(channels, markets, now = Date.now()) {
    const groups = {};
    for (const channel of channels) {
      if (channel.stale || channel.graduated || !topicConfirmed(channel)) continue;
      const key = clusterKey(channel, markets);
      if (key) (groups[key] ||= []).push(channel);
    }
    const median = values => {
      const sorted = values.sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
    };
    const clamp = value => Math.min(1, Math.max(0, value));
    return Object.fromEntries(Object.entries(groups).map(([key, group]) => {
      const count = group.length;
      const growing = group.filter(channel => (channel.avg_views_first_5 || channel.avg_views || 0) >= 20000).length / count;
      const medianViews = median(group.map(channel => channel.avg_views || 0));
      const medianRatio = median(group.map(channel => (channel.total_views || 0) / Math.max(1, channel.subs || 0)));
      const newcomers = group.filter(channel => now - Date.parse(channel.added_at) <= 30 * DAY).length;
      const supply = count <= 5 ? 1 : count <= 8 ? 0.5 : 0;
      const score = Math.round(35 * growing + 25 * clamp(Math.log10(Math.max(1, medianViews)) / 5.5)
        + 20 * clamp(medianRatio / 200) + 20 * supply);
      const [verdict, label] = count > 8 ? ['crowded', 'Много каналов в выборке']
        : growing < 0.4 || medianViews < 10000 ? ['unproven', 'Спрос не доказан']
        : count <= 5 && newcomers <= 2 ? ['open', 'Мало каналов в выборке'] : ['filling', 'Ниша заполняется'];
      return [key, {
        n: count, share_growing: growing, median_vpv: medianViews,
        newcomers_30d: newcomers, median_rpm: median(group.map(channel => channel.rpm || 0)),
        niche_ru: group.find(channel => channel.niche_ru)?.niche_ru,
        entry_score: score, verdict, verdict_ru: label,
      }];
    }));
  }

  function makeSearchIndex(channel, subniches, categories) {
    return normalize([
      channel.id, channel.handle, channel.title, channel.title_original,
      channel.description, channel.description_ru, channel.notes_ru,
      channel.niche, channel.niche_ru, channel.niche_ai, channel.niche_ai_ru,
      ...subniches, ...categories, ...(channel.tags || []), ...(channel.found_by_queries || []),
      ...(channel.videos || []).flatMap(video => [video.title, video.title_original]),
    ].filter(Boolean).join(' ').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' '));
  }

  function matches(index, terms) {
    return terms.every(term => index.includes(term));
  }

  function snapshots(daily) {
    const byDate = new Map();
    for (const row of daily || []) {
      if (!Array.isArray(row)) continue;
      const [date, subs, views] = row;
      const time = Date.parse(date);
      if (!Number.isFinite(time)) continue;
      byDate.set(time, { time, date, subs, views });
    }
    return [...byDate.values()].sort((a, b) => a.time - b.time);
  }

  function changeSeries(history, metric, days) {
    const rows = history.filter(row => Number.isFinite(row[metric]));
    if (rows.length < 2) return [];
    const cutoff = rows.at(-1).time - days * DAY;
    return rows.slice(1).flatMap((row, i) => {
      const previous = rows[i];
      if (previous.time < cutoff) return [];
      const interval = (row.time - previous.time) / DAY;
      const change = row[metric] - previous[metric];
      return [[row.date, change / interval, interval]];
    });
  }

  function measuredChange(history, metric, days, now = Date.now()) {
    if (history.length < 2) return null;
    const last = history.at(-1);
    const target = last.time - days * DAY;
    const baseline = history.find(row => row.time === target);
    if (!baseline || now - last.time > 3 * DAY) return null;
    if (!Number.isFinite(baseline[metric]) || !Number.isFinite(last[metric])) return null;
    return last[metric] - baseline[metric];
  }

  // Verify coverage before filtering. Missing counters cannot count as success.
  function seriesProof(c) {
    const total=c.videos_count??c.total_videos;
    const all=c.videos||[];
    if(!Number.isInteger(total)||total<3||c.history_limited||!Number.isFinite(c.subs)||c.subs<0||
       new Set(all.map(v=>v.id).filter(Boolean)).size!==total||
       all.some(v=>!v.id||!(v.duration_sec>0)))return null;
    const long=all.filter(v=>v.duration_sec>180);
    if(long.some(v=>v.made_for_kids||v.kids||v.views_available===false||!Number.isFinite(v.views)||
       v.views<5000||v.views<=c.subs||!Number.isFinite(Date.parse(v.published_at))))return null;
    const count=new Set(long.map(v=>v.id)).size;
    return count>=3?{count,min:Math.min(...long.map(v=>v.views))}:null;
  }
  window.NR_CATALOGUE_TOOLS = { seriesProof,
    words, makeSearchIndex, matches, snapshots, changeSeries, measuredChange, discoveryIsFresh, discoveryExpiresAt,
    languageCode, channelLanguage, videoLanguage, competitionFor, competitionEvidence, competitionCoverage,
    marketKey, allowedMarket, clusterKey, clusters, checkTopic, topicConfirmed, topicSignals, isPropertyTopic, nicheFor, COMPETITION_METHOD,
  };
})();
