(() => {
  const engine = window.NR_OPPORTUNITIES;
  const { words, allowedMarket, discoveryIsFresh } = window.NR_CATALOGUE_TOOLS;
  const STORE = 'nr:opportunities:v1';
  const RPM_STORE = 'nr:opportunityRpm:v1';
  const labels = {
    recommended: ['Хорошая точка входа', 'badge-green'],
    rpm_unknown: ['Проверить RPM', 'badge-amber'],
    early: ['Ранняя ниша · мало данных', 'badge-amber'],
    cooling: ['Свежие новички буксуют', 'badge-red'],
    rpm_low: ['RPM от $4 не подтверждён', 'badge-red'],
    crowded: ['Много новых каналов или повторов', 'badge-red'],
    weak: ['Слабый рост новичков', 'badge-red'],
    insufficient: ['Недостаточно данных', 'badge-amber'],
    stale: ['Требуется свежая проверка', 'badge-amber'],
  };
  const n = new Intl.NumberFormat('ru-RU');
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  const stat = value => Number.isFinite(value) ? n.format(value) : '—';
  const usd = value => Number.isFinite(value) ? dollars.format(value) : '—';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  function create(root, { languageName, countryName, formatNames, nicheName, getKey, saveKey, openReport }) {
    const field = name => root.querySelector('[name="' + name + '"]');
    const form = root.querySelector('form');
    const results = root.querySelector('[data-opportunities-results]');
    const message = root.querySelector('[data-opportunities-status]');
    const button = root.querySelector('[data-opportunities-scan]');
    const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
    let config, allItems = [], activeIds = new Set(), pending = new Map(), currentResults = new Map();
    let running = false;
    const compared = new Map();
    let entered = {};
    try { entered = JSON.parse(localStorage.getItem(RPM_STORE) || '{}') || {}; } catch {}
    let local = new Map();
    try { local = new Map(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch {}

    function setOptions(element, values, names, title) {
      const current = element.value;
      element.replaceChildren(new Option(title, ''), ...values.map(value => new Option(names(value), value)));
      if (values.includes(current)) element.value = current;
    }

    function marketsForLanguage() {
      const lang = field('language').value;
      setOptions(field('country'), config.markets[lang] || [], countryName, 'Все страны');
      field('country').disabled = !lang;
    }

    function update(input) {
      const refresh = !config || config.markets !== input.markets;
      const changed = refresh || config.activeChannels !== input.activeChannels;
      config = input;
      if (refresh) {
        setOptions(field('language'), Object.keys(config.markets), languageName, 'Все языки');
        marketsForLanguage();
        setOptions(field('format'), Object.keys(formatNames).filter(format => format !== 'talking_head'),
          format => formatNames[format], 'Все форматы');
      }
      if (changed) {
        allItems = engine.hypotheses(config.activeChannels, config.markets);
        activeIds = new Set(config.activeChannels.map(channel => channel.id));
      }
      if (!field('key').value) field('key').value = getKey();
      render();
    }

    function matching() {
      const terms = words(field('query').value);
      const language = field('language').value;
      const country = field('country').value;
      const format = field('format').value;
      const byId = new Map();
      currentResults = new Map();
      const now = Date.now();
      for (const result of [...Object.values(config.published || {}), ...local.values()]) {
        const item = result?.item;
        if (!item?.id || !discoveryIsFresh({ added_at: result.date }, now)) continue;
        if (item.source === 'catalogue' && item.anchor?.id && (!activeIds.has(item.anchor.id) || !allItems.some(candidate => candidate.id === item.id))) continue;
        if (!currentResults.has(result.item.id) || currentResults.get(result.item.id).date <= result.date) {
          const rpm = result.rivals ? engine.rpmEvidence(result.item, result.rivals, config.channels, config.rates, Date.now(), entered, result.providerRpm)
            : result.rpm;
          currentResults.set(result.item.id, { ...result, rpm });
        }
        byId.set(result.item.id, result.item);
      }
      for (const item of allItems) byId.set(item.id, item);
      for (const item of compared.values()) byId.set(item.id, item);
      const own = allowedMarket(config.markets, language, country)
        ? engine.custom(field('query').value, { language, country, format }) : null;
      if (own && !byId.has(own.id)) byId.set(own.id, own);

      return [...byId.values()].filter(item => {
        if ((language && item.language !== language) || (country && item.country !== country) ||
            (format && item.format !== format)) return false;
        const haystack = words([
          item.label, item.niche === 'custom' ? '' : nicheName(item.niche), item.query, item.anchor?.title,
        ].join(' ')).join(' ');
        return terms.every(term => haystack.includes(term));
      });
    }

    function rpmForm(item, result) {
      if (!result?.rivals?.length) return '';
      const already = new Set((result.rpm.evidence || []).map(row => row.channelId));
      const growing = new Set((result.references || []).filter(row => row.state === 'growing').map(row => row.id));
      const candidates = result.rivals.slice().sort((a, b) =>
        Number(already.has(b.id)) - Number(already.has(a.id)) || Number(growing.has(b.id)) - Number(growing.has(a.id))).slice(0, 8);
      const estimates = (result.rpm.evidence || []).map(row => '<li>' + escape(row.title || row.channelId) + ' · ' + usd(row.value) +
        ' · ' + (row.kind === 'youtube_analytics' ? 'YouTube Studio' : 'оценка NexLev') +
        (row.kind === 'nexlev_video' ? ' по <a href="https://youtu.be/' + encodeURIComponent(row.videoId) +
          '" target="_blank" rel="noopener">видео</a>' : '') +
        (row.entered ? ', добавлено вручную' : '') + '</li>').join('');
      return '<details class="opportunity-rpm"><summary>Источники RPM и свой замер</summary>' +
        (estimates ? '<ul>' + estimates + '</ul>' : '') + '<form data-rpm-form="' + escape(item.id) + '">' +
        '<p class="muted">Добавьте RPM длинных видео для каналов из этой выборки. Записи останутся в вашем браузере.</p>' +
        '<label>Источник для новых значений<select name="source"><option value="nexlev">Оценка NexLev</option>' +
        '<option value="youtube_analytics">Данные YouTube Studio</option></select></label>' +
        candidates.map(row => '<label><a href="https://youtube.com/channel/' + encodeURIComponent(row.id) +
          '" target="_blank" rel="noopener">' + escape(row.title) + '</a><input type="number" step="0.01" min="0" max="200" ' +
          'name="channel-rpm" data-rpm-channel="' + escape(row.id) + '" placeholder="USD / 1 000 просмотров"></label>').join('') +
        '<button type="submit" class="btn">Сохранить RPM</button></form></details>';
    }

    function compareForm(item) {
      const others = (config.markets[item.language] || []).filter(country => country !== item.country);
      if (!others.length) return '';
      return '<details><summary>Сравнить с другой страной</summary><form class="opportunity-compare" data-compare-form="' + escape(item.id) +
        '"><label>Страна каналов<select name="compare-country">' + others.map(country =>
          '<option value="' + escape(country) + '">' + escape(countryName(country)) + '</option>').join('') +
        '</select></label><button type="submit" class="btn"' + (running ? ' disabled' : '') + '>Добавить рынок</button></form></details>';
    }

    function decision(type, result) {
      if (!result || type === 'stale') return '';
      const { reading: r, recent, rpm } = result;
      if (result.partial) return 'Сбор неполный. Проверено каналов ' + stat(result.checked) + ' из ' + stat(result.eligible) + '. Повторите замер или уточните тему.';
      if (type === 'early') return 'Уже есть рост, но для вывода нужны хотя бы пять сопоставимых новичков.';
      if (r.reason) return r.reason;
      if (!result.hops) return 'Не найдено подходящих заголовков для второго круга поиска.';
      if (result.recentTitles < 5) return 'За неделю найдено меньше пяти роликов для проверки повторов.';
      if (type === 'cooling') return 'Среди вошедших за 45 дней растут только ' + recent.growing + ' из ' + recent.comparable + '.';
      if (type === 'crowded') return result.weeklyPressure > 5 ? 'За неделю вошло больше пяти каналов.' : 'Похожие заголовки повторяют больше четырёх каналов.';
      if (type === 'weak') return 'Для отбора нужны ИТВ от 65 и рост хотя бы у 60% новичков.';
      if (type === 'rpm_unknown') return 'Проверка конкуренции пройдена. Добавьте оценки RPM ещё для ' + (2 - rpm.count) + ' кан.';
      if (type === 'rpm_low') return 'Нужны медиана от $4 и как минимум два канала с RPM от $4.';
      return 'Условия отбора выполнены. Сверьте формат и свежие ролики конкурентов перед запуском.';
    }

    function card(item, result) {
      const type = result ? engine.status(result) : null;
      const [tag, style] = labels[type] || (item.source === 'case_study'
        ? ['Тема для сравнения', ''] : item.source === 'custom' ? ['Свой запрос', ''] : [item.anchor?.breakout ? 'Первый хит · проверить спрос' : 'По свежим роликам каталога', '']);
      const resultFresh = type && type !== 'stale';
      const reading = resultFresh ? result.reading : null;
      const rpm = resultFresh ? result.rpm : engine.rpmEvidence(item, [], [], config.rates);
      const rpmText = rpm.count ? usd(rpm.observed) + ' · ' + stat(rpm.count) + ' кан.'
        : rpm.baseline == null ? '—' : '≈ ' + usd(rpm.baseline) + ' · ориентир';
      const evidence = reading ? [
        ['Проверено каналов', stat(result.checked)],
        ['Неясен формат', stat(result.uncertain?.length)],
        ['ИТВ', reading.score == null ? '—' : reading.score + '/100'],
        ['Растут среди новичков', reading.comparable ? stat(reading.growing) + ' из ' + stat(reading.comparable) : '—'],
        ['Растут из вошедших за 45 дней', result.recent?.comparable ? result.recent.growing + ' из ' + result.recent.comparable : '—'],
        ['Новые за 7 дней', stat(result.weeklyPressure)],
        ['Вошли за предыдущие 3 недели', stat(result.priorEntrants)],
        ['Каналов с похожими заголовками', stat(result.cloneChannels)],
        ['Прямых конкурентов в выборке', stat(reading.rivals)],
        ['RPM длинных видео', rpmText],
      ] : [['RPM длинных видео', rpmText]];
      const examples = resultFresh && result.references.length ? '<details><summary>Посмотреть каналы и ролики</summary><ul>' +
        result.references.map(ref => '<li><a href="https://youtube.com/channel/' + encodeURIComponent(ref.id) +
          '" target="_blank" rel="noopener">' + escape(ref.title) + '</a> · ' + (ref.state === 'growing' ? 'растёт' : 'рост слабый') +
          ' · <a href="https://youtu.be/' + encodeURIComponent(ref.videoId) + '" target="_blank" rel="noopener">ролик</a> · медиана ' +
          stat(ref.ordinary) + '</li>').join('') + '</ul></details>'
        : item.anchor ? '<p class="muted">Сигнал спроса · <a href="https://youtu.be/' +
          encodeURIComponent(item.anchor.videoId) + '" target="_blank" rel="noopener">' + escape(item.anchor.title) +
          '</a> · ' + stat(item.anchor.views) + ' просмотров · каналов с этой темой в первоначальной выборке ' +
          stat(item.anchor.creators) + '</p>' : '';
      const entrants = reading?.entrants?.length ? '<details><summary>Все сопоставимые новички · ' + reading.entrants.length +
        '</summary><ol>' + reading.entrants.map(row => '<li><a target="_blank" rel="noopener" href="https://youtube.com/channel/' +
        encodeURIComponent(row.id) + '">' + escape(row.title) + '</a> · ' + dateFormat.format(Date.parse(row.firstInNiche)) +
        ' · ' + (row.state === 'growing' ? 'растёт' : 'буксует') + ' · медиана ' + stat(row.ordinary) + '</li>').join('') + '</ol></details>' : '';
      const uncertain = resultFresh && result.uncertain?.length ? '<details><summary>Без оценки формата · ' +
        result.uncertain.length + '</summary><p class="muted">Эти каналы совпали по теме, но не вошли в расчёт ИТВ.</p><ul>' +
        result.uncertain.map(row => '<li><a target="_blank" rel="noopener" href="https://youtu.be/' +
          encodeURIComponent(row.video) + '">' + escape(row.title) + '</a></li>').join('') + '</ul></details>' : '';
      const why = decision(type, result);
      const timestamp = reading ? 'Замер ' + dateFormat.format(Date.parse(result.date)) +
        ' · запросов ' + stat(result.searches) + ', из них второй круг ' + stat(result.hops) : '';
      return '<article class="block opportunity-card">' +
        '<div class="opportunity-heading"><h3>' + escape(item.label) + '</h3><span class="pill ' + style + '">' + tag + '</span></div>' +
        '<p class="muted">' + escape([item.niche !== 'custom' ? nicheName(item.niche) : '', languageName(item.language),
          countryName(item.country), formatNames[item.format] || item.format].filter(Boolean).join(' · ')) + '</p>' +
        '<dl class="opportunity-metrics">' + evidence.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + escape(v) + '</dd></div>').join('') + '</dl>' +
        (timestamp ? '<p class="muted">' + escape(timestamp) + '</p>' : '') +
        (why ? '<p>' + escape(why) + '</p>' : '') + entrants + uncertain + examples +
        '<details><summary>Поисковые фразы</summary>' + escape(item.queries.slice(0, 3).join(' · ')) + '</details>' +
        (resultFresh ? rpmForm(item, result) : '') + compareForm(item) +
        '<div class="opportunity-actions"><button type="button" class="btn' + (reading ? '' : ' btn-red') + '" data-check="' +
        escape(item.id) + '"' + (running ? ' disabled' : '') + '>' + (reading ? 'Обновить замер' : 'Проверить рынок') + '</button>' +
        '<button type="button" class="btn" data-open-opportunity="' + escape(item.id) + '">Открыть разбор</button></div></article>';
    }

    function render() {
      if (!config) return;
      const matchingItems = matching();
      pending = new Map(matchingItems.map(item => [item.id, item]));
      button.disabled = running || !matchingItems.some(item => {
        const value = currentResults.get(item.id);
        return !value || engine.status(value) === 'stale';
      });
      const sections = {
        recommended: [], early: [], measured: [], case_study: [], unmeasured: [],
      };
      for (const item of matchingItems) {
        const result = currentResults.get(item.id);
        const type = result && engine.status(result);
        const section = type === 'recommended' || type === 'early' ? type : type && type !== 'stale' ? 'measured'
          : item.source === 'case_study' ? 'case_study' : 'unmeasured';
        sections[section].push({ item, result });
      }
      sections.recommended.sort((a, b) => a.result.weeklyPressure - b.result.weeklyPressure ||
        a.result.cloneChannels - b.result.cloneChannels || b.result.reading.score - a.result.reading.score ||
        b.result.rpm.observed - a.result.rpm.observed);
      sections.measured.sort((a, b) => (b.result.reading.score ?? -1) - (a.result.reading.score ?? -1));
      sections.unmeasured.sort((a, b) => Number(b.item.source === 'custom') - Number(a.item.source === 'custom'));
      const section = (name, title, count) => sections[name].length ?
        '<section class="opportunity-section"><h3>' + title + ' (' + sections[name].length + ')</h3><div class="opportunity-cards">' +
        sections[name].slice(0, count).map(({ item, result }) => card(item, result)).join('') + '</div>' +
        (sections[name].length > count ? '<p class="muted">Показано ' + count + '. Чтобы сузить список, укажите тему, язык или формат.</p>' : '') + '</section>' : '';
      results.innerHTML = (
        section('recommended', 'Прошли отбор', 30) +
        (matchingItems.length && !sections.recommended.length
          ? '<p class="muted">В этой выдаче пока нет подниш, которые прошли все условия отбора.</p>' : '') +
        section('early', 'Ранние сигналы · нужен повторный замер', 12) +
        section('measured', 'Последние замеры', 24) +
        section('unmeasured', 'Новые кандидаты', 18) +
        section('case_study', 'Темы из разборов и эфира', 14)
      ) || '<p class="muted">По фильтрам ничего не найдено. Для своего запроса укажите язык, страну и формат.</p>';
    }

    async function run(items) {
      if (running || !items.length) return;
      const key = field('key').value.trim() || getKey();
      if (!key) {
        root.querySelector('[data-opportunities-key]').open = true;
        field('key').focus();
        message.textContent = 'Для свежего замера нужен ваш ключ YouTube Data API v3.';
        return;
      }
      running = true;
      saveKey(key);
      render();
      let completed = 0;
      let stopped = '';
      try {
        for (const item of items) {
          const result = await engine.measure(item, { ...config, key }, step => {
            message.textContent = item.label + ' · ' + step;
          });
          local.set(item.id, result);
          const entries = [...local.entries()].sort((a, b) => b[1].date.localeCompare(a[1].date)).slice(0, 60);
          try { localStorage.setItem(STORE, JSON.stringify(entries)); } catch {}
          completed++;
          if (result.partial && !result.eligible) {
            stopped = ' Последний замер неполный. Он не участвует в отборе.';
            break;
          }
        }
        message.textContent = 'Замеров выполнено: ' + completed + ' из ' + items.length + '.' + stopped;
      } catch (error) {
        message.textContent = error instanceof window.NR_LIVE.ApiDisabled || error instanceof window.NR_LIVE.QuotaExhausted
          ? error.message : 'Запрос не завершён. Повторите проверку позже.';
      } finally {
        running = false;
        render();
      }
    }

    root.querySelectorAll('[data-family]').forEach(button => button.addEventListener('click', () => {
      field('language').value = '';
      marketsForLanguage();
      field('country').value = '';
      field('format').value = '';
      field('query').value = button.dataset.family;
      message.textContent = '';
      render();
    }));
    form.addEventListener('input', event => {
      if (event.target.name === 'key' || !config) return;
      if (event.target.name === 'language') marketsForLanguage();
      render();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const items = [...pending.values()].filter(item => !currentResults.has(item.id) || engine.status(currentResults.get(item.id)) === 'stale');
      const priority = item => {
        if (item.source === 'custom') return 2;
        const { baseline } = engine.rpmEvidence(item, [], [], config.rates);
        return (baseline ?? 0) >= engine.MIN_RPM ? 1 : 0;
      };
      items.sort((a, b) => priority(b) - priority(a));
      run(items.slice(0, 2));
    });
    results.addEventListener('submit', event => {
      const comparison = event.target.closest('[data-compare-form]');
      if (comparison) {
        event.preventDefault();
        const item = pending.get(comparison.dataset.compareForm);
        const other = item && engine.inMarket(item, comparison.elements['compare-country'].value, config.markets);
        if (!other) return;
        compared.set(other.id, other);
        field('country').value = '';
        field('query').value = item.query;
        render();
        message.textContent = 'Рынок добавлен к этой поднише. Выберите «Проверить рынок», чтобы сравнить результаты.';
        return;
      }
      const entry = event.target.closest('[data-rpm-form]');
      if (!entry) return;
      event.preventDefault();
      const rivals = new Set((currentResults.get(entry.dataset.rpmForm)?.rivals || []).map(row => row.id));
      const kind = entry.elements.source.value;
      if (!['nexlev', 'youtube_analytics'].includes(kind)) return;
      let saved = 0;
      for (const input of entry.querySelectorAll('[data-rpm-channel]')) {
        const channel = input.dataset.rpmChannel;
        const value = input.valueAsNumber;
        if (!rivals.has(channel) || !Number.isFinite(value) || value < 0 || value > 200) continue;
        entered[channel] = { value, kind, date: new Date().toISOString() };
        saved++;
      }
      if (!saved) {
        message.textContent = 'Укажите хотя бы одно значение RPM.';
        return;
      }
      try { localStorage.setItem(RPM_STORE, JSON.stringify(entered)); } catch {}
      message.textContent = 'Сохранено значений RPM: ' + saved + '. Выдача пересчитана.';
      render();
    });
    results.addEventListener('click', event => {
      const target = event.target.closest('[data-check], [data-open-opportunity]');
      if (!target) return;
      const item = pending.get(target.dataset.check || target.dataset.openOpportunity);
      if (!item) return;
      if (target.dataset.check) run([item]);
      else openReport(engine.scopeFor(item));
    });
    return { update };
  }

  window.NR_OPPORTUNITY_UI = { create };
})();

