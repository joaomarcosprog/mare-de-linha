import { FORECAST_MAX_AGE_MS, profiles, levels, windowLabel } from './guide.js';
import { compass, format, minuteLabel, plusDay, prettyDate, urls } from './data.js';
import { actionText, blank, cleanLabel, escape, marker, sourceLink } from './ui.js';

export function statusChip(state, text, short = false) {
  const level = levels[state] || levels.unknown;
  return `<span class="level tone-${state}">${marker(level.icon)}${escape(text || (short ? level.short : level.label))}</span>`;
}

const timeOf = (time) => (typeof time === 'string' ? time.slice(11, 16) : '—');
const finite = Number.isFinite;

export function dateName(date, today) {
  return date === today ? 'Hoje' : date === plusDay(today, 1) ? 'Amanhã' : cleanLabel(prettyDate(date, { weekday: 'long' }));
}

export function shortDateLabel(date) {
  return cleanLabel(prettyDate(date, { weekday: 'short', day: '2-digit', month: 'short' })).replace(/\./g, '');
}

export function profileOptions(selected) {
  return `<div class="places">${Object.entries(profiles).map(([id, profile]) => `
    <button class="place${selected === id ? ' pinned-gps' : ''}" type="button" data-do="profile:${id}" aria-pressed="${selected === id}">
      ${marker(profile.icon)}
      <span><strong>${escape(profile.label)}</strong><small>${escape(profile.note)}</small></span>
      <span class="end">${marker(selected === id ? 'check' : 'chevron-right')}</span>
    </button>`).join('')}</div>`;
}

function checkItem(state, label) {
  const cls = state === 'ok' ? 'ok' : state === 'warn' ? 'warn' : state === 'risk' ? 'risk' : 'off';
  const sym = state === 'ok' ? '✓' : state === 'warn' || state === 'risk' ? '!' : '–';
  return `<li><span class="check-dot ${cls}" aria-hidden="true">${sym}</span><span>${escape(label)}</span></li>`;
}

export function potentialHeroCard(row, forecast, caption, loading, pressureDelta) {
  const state = row?.state || 'unknown';
  const score = finite(row?.score) ? row.score : null;
  const r = 46;
  const circ = 2 * Math.PI * r;
  const offset = score !== null ? circ * (1 - Math.max(0, Math.min(100, score)) / 100) : circ;

  const isRiver = !forecast?.profile?.wave;
  const verdictShort = {
    excellent: 'Dia excelente',
    good: 'Bom dia',
    regular: 'Dia regular',
    weak: 'Pouco favorável',
    poor: 'Desfavorável',
    risk: 'Atenção: risco',
    unknown: loading ? 'Calculando…' : 'Sem leitura',
  }[state] || 'Sem leitura';

  const w = row?.weather || {};
  const m = row?.marine || {};
  const tideCheck = isRiver
    ? (row?.river?.ratio >= 0.15 ? ['warn', 'Vazão em alta'] : finite(row?.river?.value) ? ['ok', 'Vazão estável'] : ['off', 'Vazão sem dados'])
    : (row?.tide ? (Math.abs(row.tide.change) >= 0.055 ? ['ok', `Maré ${row.tide.name.toLowerCase()}`] : ['warn', 'Maré parada']) : ['off', 'Maré sem dados']);

  const windCheck = finite(w.wind_speed_10m)
    ? (row?.hazards?.some((h) => h.code === 'wind') ? ['risk', 'Vento forte'] : row?.factors?.wind?.value >= 80 ? ['ok', 'Vento fraco'] : ['warn', 'Vento moderado'])
    : ['off', 'Vento sem dados'];

  const pressCheck = finite(pressureDelta)
    ? (Math.abs(pressureDelta) >= 2.5 ? ['warn', pressureDelta < 0 ? 'Pressão caindo' : 'Pressão subindo'] : ['ok', 'Pressão estável'])
    : ['off', 'Pressão s/ base'];

  const moonShort = (forecast?.sky?.phase || '').toLowerCase().replace('gibosa ', '');
  const moonCheck = moonShort
    ? (row?.lunar === 'Janela maior' || row?.lunar === 'Janela menor' ? ['ok', `Lua ${moonShort}`] : ['warn', `Lua ${moonShort}`])
    : ['off', 'Lua sem leitura'];

  const seaCheck = isRiver
    ? (finite(w.precipitation_probability) ? (w.precipitation_probability >= 65 ? ['warn', 'Chuva provável'] : ['ok', 'Pouca chuva']) : ['off', 'Chuva sem dados'])
    : (finite(m.wave_height) ? (row?.hazards?.some((h) => h.code === 'wave' || h.code === 'swell') ? ['risk', 'Ondas fortes'] : row?.factors?.waves?.value >= 80 ? ['ok', 'Mar favorável'] : ['warn', 'Mar mexido']) : ['off', 'Mar sem dados']);

  const checks = [tideCheck, windCheck, pressCheck, moonCheck, seaCheck];

  return `<section class="potential-card tone-${state}" aria-label="Potencial de pesca">
    <div class="potential-verdict">
      <p>Hoje é um</p>
      <strong>${escape(verdictShort)}</strong>
      <p>${state === 'risk' ? 'para redobrar cuidado!' : 'para pescar!'}</p>
      <small>${escape(caption)}</small>
    </div>
    <div class="gauge-wrap" role="img" aria-label="${score !== null ? `Potencial ${score} por cento` : 'Sem pontuação disponível'}">
      <svg class="gauge-svg" viewBox="0 0 112 112" aria-hidden="true">
        <circle class="gauge-track" cx="56" cy="56" r="${r}"/>
        <circle class="gauge-arc" cx="56" cy="56" r="${r}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
      </svg>
      <div class="gauge-center">
        ${marker('fish')}
        <strong>${score !== null ? `${score}%` : '—'}</strong>
        <span>Potencial</span>
      </div>
    </div>
    <ul class="potential-checks">
      ${checks.map(([st, label]) => checkItem(st, label)).join('')}
    </ul>
  </section>`;
}

export function dataHealthPanel(sources, { loading = false, now = Date.now() } = {}) {
  if (!sources?.length) return '';
  const ageLabel = (stamp) => {
    const minutes = Math.floor(Math.max(0, now - stamp) / 60000);
    if (minutes < 1) return 'agora';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours} h`;
    const days = Math.floor(hours / 24);
    return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
  };
  const entries = sources.map(({ id, label, stamp, failed }) => {
    const hasData = Number.isFinite(stamp) && stamp > 0;
    const stale = hasData && now - stamp > FORECAST_MAX_AGE_MS;
    let status;
    let tone = 'ok';
    if (loading) {
      status = hasData ? `Atualizando · último dado ${ageLabel(stamp)}` : 'Buscando previsão…';
      tone = hasData && stale ? 'warn' : 'loading';
    } else if (failed && hasData) {
      status = `Falha ao atualizar · usando dado de ${ageLabel(stamp)}`;
      tone = 'warn';
    } else if (failed) {
      status = 'Indisponível · sem previsão carregada';
      tone = 'error';
    } else if (!hasData) {
      status = 'Sem dados carregados';
      tone = 'error';
    } else if (stale) {
      status = `Dado antigo ${ageLabel(stamp)} · pode estar desatualizado`;
      tone = 'warn';
    } else {
      status = `Atualizado ${ageLabel(stamp)}`;
    }
    return `<li class="data-health-item tone-${tone}" data-source="${escape(id)}"><strong>${escape(label)}</strong><span>${escape(status)}</span></li>`;
  }).join('');
  return `<section class="data-health" aria-label="Estado das previsões" aria-live="polite">
    <div><strong>Estado dos dados</strong><button type="button" class="text-button" data-do="refresh" ${loading ? 'disabled' : ''}>${loading ? 'Atualizando…' : 'Atualizar'}</button></div>
    <ul>${entries}</ul>
  </section>`;
}

export function homeWindowsPanel(plan) {
  const best = plan?.best;
  const alt = plan?.alternative;
  let content = '';
  if (best) {
    const pair = alt ? [best, alt].sort((a, b) => a.from.localeCompare(b.from)) : [best];
    const [first, second] = pair;
    const isFirstLate = Number(first.from.slice(11, 13)) >= 12;
    content = `<button type="button" class="win-card${isFirstLate ? ' alt' : ''}" data-do="page:ai">
      ${marker(isFirstLate ? 'sunset' : 'sunrise')}
      <span><strong>${windowLabel(first)}</strong><small>${escape(levels[first.state]?.short || 'Bom')}</small></span>
    </button>
    ${second ? `<button type="button" class="win-card${isFirstLate ? '' : ' alt'}" data-do="page:ai">
      ${marker(isFirstLate ? 'sunrise' : 'sunset')}
      <span><strong>${windowLabel(second)}</strong><small>${escape(levels[second.state]?.short || 'Alternativa')}</small></span>
    </button>` : `<button type="button" class="win-card alt" data-do="forecast-tab:week">
      ${marker('calendar-range')}
      <span><strong>Próximos 7 dias</strong><small>Comparar janelas</small></span>
    </button>`}`;
  } else {
    content = `<div class="win-card empty-win">
      ${marker('clock-4')}
      <span><strong>${plan?.hazardTimes?.length ? 'Atenção aos riscos do dia' : 'Sem janela longa favorável hoje'}</strong><small>Toque em Ver análise para comparar horários</small></span>
    </div>`;
  }
  return `<section class="home-panel">
    <div class="panel-head">
      <span>${marker('clock-4')}Melhores horários de pesca</span>
      <button type="button" class="panel-link" data-do="page:ai">Ver análise${marker('chevron-right')}</button>
    </div>
    <div class="windows-pair">${content}</div>
  </section>`;
}

export function modalityTilesPanel(profileId) {
  const thirdId = ['river', 'mangrove', 'estuary'].includes(profileId) ? profileId : 'estuary';
  const thirdMeta = thirdId === 'river'
    ? ['river', 'Rio', 'Água doce', 'waves']
    : thirdId === 'mangrove'
      ? ['mangrove', 'Manguezal', 'Canais', 'trees']
      : ['estuary', 'Estuário', 'Rio/Mangue', 'route'];

  const tiles = [
    ['beach', 'Praia', 'Surfcasting', 'umbrella'],
    ['rocks', 'Costão', 'Pedras', 'mountain'],
    thirdMeta,
  ];
  const isCustomActive = !tiles.some(([id]) => id === profileId);

  return `<section class="home-panel">
    <div class="panel-head">
      <span>${marker('sliders-horizontal')}Modalidade</span>
      <button type="button" class="panel-link" data-do="profiles">Alterar${marker('chevron-right')}</button>
    </div>
    <div class="modality-grid">
      ${tiles.map(([id, label, sub, icon]) => {
        const active = profileId === id;
        return `<button type="button" class="mod-tile${active ? ' active' : ''}" data-do="profile:${id}" aria-pressed="${active}">
          ${active ? '<span class="mod-check" aria-hidden="true">✓</span>' : ''}
          ${marker(icon)}
          <strong>${label}</strong>
          <small>${sub}</small>
        </button>`;
      }).join('')}
      <button type="button" class="mod-tile${isCustomActive ? ' active' : ''}" data-do="profiles">
        ${isCustomActive ? '<span class="mod-check" aria-hidden="true">✓</span>' : ''}
        ${marker('layout-grid')}
        <strong>Todas</strong>
        <small>${isCustomActive ? escape(profiles[profileId]?.label || '7 opções') : '7 modos'}</small>
      </button>
    </div>
  </section>`;
}

export function homeTideSvg(tideData) {
  const valid = (tideData?.points || []).filter((p) => finite(p.value));
  if (valid.length < 2) return blank('Sem leitura de maré disponível para hoje.');

  const lo = Math.min(...valid.map((p) => p.value), ...(tideData.items || []).map((i) => i.value));
  const hi = Math.max(...valid.map((p) => p.value), ...(tideData.items || []).map((i) => i.value));
  const span = Math.max(hi - lo, 0.3);
  const bottom = lo - span * 0.1;
  const top = hi + span * 0.16;

  const x = (min) => 38 + (min / 1440) * 304;
  const y = (val) => 116 - ((val - bottom) / (top - bottom)) * 70;

  // Build smooth path via midpoint quadratic smoothing
  let line = `M${x(valid[0].minute).toFixed(1)},${y(valid[0].value).toFixed(1)}`;
  for (let i = 1; i < valid.length; i++) {
    const px = x(valid[i - 1].minute);
    const py = y(valid[i - 1].value);
    const cx = x(valid[i].minute);
    const cy = y(valid[i].value);
    const mx = ((px + cx) / 2).toFixed(1);
    const my = ((py + cy) / 2).toFixed(1);
    line += ` Q${px.toFixed(1)},${py.toFixed(1)} ${mx},${my}`;
  }
  const last = valid[valid.length - 1];
  line += ` L${x(last.minute).toFixed(1)},${y(last.value).toFixed(1)}`;
  const area = `${line} L${x(last.minute).toFixed(1)},118 L${x(valid[0].minute).toFixed(1)},118 Z`;

  // Pick up to 2 callouts: highest high and lowest low
  const items = tideData.items || [];
  const highItem = items.filter((i) => i.type === 'high').sort((a, b) => b.value - a.value)[0];
  const lowItem = items.filter((i) => i.type === 'low').sort((a, b) => a.value - b.value)[0];
  const callouts = [lowItem, highItem].filter(Boolean);

  const calloutMarkup = callouts.map((item) => {
    const cx = x(item.minute);
    const cy = y(item.value);
    const boxW = 62;
    const boxH = 29;
    const bx = Math.max(40, Math.min(342 - boxW, cx - boxW / 2));
    const by = item.type === 'high' ? Math.max(4, cy - boxH - 12) : Math.max(10, cy - boxH - 10);
    return `<line class="home-tide-drop" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" y2="118"/>
      <circle class="home-tide-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4"/>
      <rect class="callout-box" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${boxW}" height="${boxH}" rx="7"/>
      <text class="callout-val" x="${(bx + boxW / 2).toFixed(1)}" y="${(by + 13).toFixed(1)}" text-anchor="middle">${format(item.value, 2)} m</text>
      <text class="callout-time" x="${(bx + boxW / 2).toFixed(1)}" y="${(by + 24).toFixed(1)}" text-anchor="middle">${minuteLabel(item.minute)}</text>`;
  }).join('');

  return `<svg class="home-tide-svg" viewBox="0 0 356 138" role="img" aria-label="Curva de maré de hoje em metros">
    <defs>
      <linearGradient id="ht-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    ${[hi, (hi + lo) / 2, lo].map((val) => `
      <text x="1" y="${(y(val) + 3).toFixed(1)}">${format(val, 1)} m</text>
      <line class="home-tide-axis" x1="38" x2="342" y1="${y(val).toFixed(1)}" y2="${y(val).toFixed(1)}"/>`).join('')}
    <path d="${area}" fill="url(#ht-fill)"/>
    <path class="home-tide-line" d="${line}"/>
    ${calloutMarkup}
    ${[0, 360, 720, 1080, 1440].map((m) => `<text x="${x(m).toFixed(1)}" y="133" text-anchor="middle">${m === 1440 ? '24:00' : `${String(m / 60).padStart(2, '0')}:00`}</text>`).join('')}
  </svg>`;
}

export function homeTidePanel(forecast, row) {
  const isRiver = !forecast?.profile?.wave;
  if (isRiver) {
    const flow = finite(row?.river?.value) ? `${format(row.river.value, 0)} m³/s` : 'Sem leitura recente';
    const trend = finite(row?.river?.ratio) ? (row.river.ratio >= 0.15 ? 'Em alta' : row.river.ratio <= -0.15 ? 'Em baixa' : 'Estável') : 'Tendência regional';
    return `<section class="home-panel">
      <div class="panel-head">
        <span>${marker('waves')}Vazão do rio hoje</span>
        <button type="button" class="panel-link" data-do="forecast-tab:weather">Ver detalhes${marker('chevron-right')}</button>
      </div>
      <div class="trend">
        <div class="stat"><small>Vazão regional (GloFAS)</small><strong>${escape(flow)}</strong></div>
        <div class="stat"><small>Tendência</small><strong>${escape(trend)}</strong></div>
      </div>
    </section>`;
  }
  return `<section class="home-panel">
    <div class="panel-head">
      <span>${marker('waves')}Maré de hoje ${forecast?.tide?.official ? '<span class="badge good">CHM</span>' : ''}</span>
      <button type="button" class="panel-link" data-do="forecast-tab:tide">Ver marés${marker('chevron-right')}</button>
    </div>
    ${homeTideSvg(forecast?.tide)}
  </section>`;
}

export function liveMetricsStrip(row, forecast, pressureDelta) {
  const w = row?.weather || {};
  const m = row?.marine || {};
  const isRiver = !forecast?.profile?.wave;
  const pressArrow = finite(pressureDelta) ? (pressureDelta >= 0.5 ? `↑ +${format(pressureDelta, 0)}` : pressureDelta <= -0.5 ? `↓ ${format(pressureDelta, 0)}` : '→ 0') : '—';
  const tempMain = finite(w.temperature_2m) ? `${format(w.temperature_2m, 0)}°C` : '—';
  const tempSub = finite(w.apparent_temperature) ? `${format(w.apparent_temperature, 0)}° sens.` : 'Ar';
  const windMain = finite(w.wind_speed_10m) ? `${format(w.wind_speed_10m, 0)} km/h` : '—';
  const windSub = finite(w.wind_direction_10m) ? compass(w.wind_direction_10m) : 'Vento';
  const pressMain = finite(w.pressure_msl) ? `${format(w.pressure_msl, 0)} hPa` : '—';
  const fourthMain = isRiver
    ? (finite(row?.river?.value) ? `${format(row.river.value, 0)} m³/s` : '—')
    : (finite(m.wave_height) ? `${format(m.wave_height, 1)} m` : '—');
  const fourthSub = isRiver ? 'Vazão' : (finite(m.wave_period) ? `${format(m.wave_period, 1)} s` : 'Ondas');
  const rainMain = finite(w.precipitation_probability) ? `${format(w.precipitation_probability, 0)}%` : '—';

  return `<section class="metrics-strip" aria-label="Métricas atuais">
    <div class="metric-cell temp">${marker('thermometer')}<strong>${tempMain}</strong><small>${tempSub}</small></div>
    <div class="metric-cell wind">${marker('wind')}<strong>${windMain}</strong><small>${windSub}</small></div>
    <div class="metric-cell press">${marker('gauge')}<strong>${pressMain}</strong><small>(${pressArrow})</small></div>
    <div class="metric-cell wave">${marker('waves')}<strong>${fourthMain}</strong><small>${fourthSub}</small></div>
    <div class="metric-cell rain">${marker('droplets')}<strong>${rainMain}</strong><small>Chuva</small></div>
  </section>`;
}

export function activity24hChart(activity) {
  const hours = activity?.hours || [];
  if (!hours.length) return blank('Sem dados de atividade para o dia.');
  const barW = 10.5;
  const gap = 3.2;
  const left = 10;
  const baseY = 74;
  const maxH = 54;

  const frames = (activity.peakWindows || []).map((w) => {
    const x1 = left + w.startHour * (barW + gap) - 3;
    const x2 = left + w.endHour * (barW + gap) + barW + 3;
    return `<rect class="act-frame${w.tone === 'good' ? ' good' : ''}" x="${x1.toFixed(1)}" y="10" width="${(x2 - x1).toFixed(1)}" height="68" rx="6"/>`;
  }).join('');

  const bars = hours.map((h) => {
    const x = left + h.hour * (barW + gap);
    const height = Math.max(6, (h.score / 100) * maxH);
    const y = baseY - height;
    return `<rect class="act-bar ${h.tier}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${height.toFixed(1)}" rx="2.5">
      <title>${h.label}: ${h.score}%</title>
    </rect>`;
  }).join('');

  const labels = [0, 3, 6, 9, 12, 15, 18, 21].map((hr) => {
    const x = left + hr * (barW + gap) + barW / 2;
    return `<text class="act-axis" x="${x.toFixed(1)}" y="90" text-anchor="middle">${String(hr).padStart(2, '0')}h</text>`;
  }).join('');

  return `<svg class="activity24-svg" viewBox="0 0 346 96" role="img" aria-label="Janela de atividade dos peixes em 24 horas">
    ${frames}${bars}${labels}
  </svg>`;
}

export function speciesGridMarkup(list, selectedId, expanded = false) {
  if (!list?.length) return blank('Sem espécies catalogadas para esta modalidade.');
  return `<div class="species-grid${expanded ? ' expanded' : ''}">${list.map((sp) => {
    const sel = sp.id === selectedId;
    const metaCls = sp.activityLevel === 'Média' ? 'media' : '';
    const bars = Array.from({ length: 4 }, (_, i) => `<i${i < sp.signalBars ? ' class="on"' : ''}></i>`).join('');
    return `<button type="button" class="species-card${sel ? ' selected' : ''}" data-do="target-species:${escape(sp.id)}" aria-pressed="${sel}">
      <img src="${escape(sp.img)}" alt="${escape(sp.name)}" loading="lazy" width="160" height="96">
      <strong>${escape(sp.name)}</strong>
      <span class="species-meta ${metaCls}"><span class="signal-bars" aria-hidden="true">${bars}</span>${escape(sp.activityLevel)}</span>
      ${expanded ? `<small class="caption">${escape(sp.tips)}</small>` : ''}
    </button>`;
  }).join('')}</div>`;
}

export function baitsGridMarkup(list, expanded = false) {
  if (!list?.length) return blank('Sem iscas sugeridas.');
  return `<div class="baits-grid${expanded ? ' expanded' : ''}">${list.map((bait) => `
    <article class="bait-card">
      <img src="${escape(bait.img)}" alt="${escape(bait.name)}" loading="lazy" width="160" height="96">
      <div>
        <strong>${escape(bait.name)}</strong>
        <small>${escape(bait.subtitle)}</small>
        ${expanded ? `<p>${escape(bait.rigging)}</p><p class="caption">${escape(bait.retrieve)}</p>` : ''}
      </div>
    </article>`).join('')}</div>`;
}

export function riskCard(hours, note = '') {
  const risks = new Map();
  for (const hour of hours || []) {
    for (const alert of hour?.hazards || []) {
      if (!risks.has(alert.code)) risks.set(alert.code, { ...alert, first: hour.time, last: hour.time, count: 1 });
      else { const existing = risks.get(alert.code); existing.last = hour.time; existing.count++; }
    }
  }
  if (!risks.size) return '';
  return `<section class="risk-box" aria-label="Riscos previstos">
    <header>${marker('triangle-alert')}<h2>Condições potencialmente perigosas</h2></header>
    ${[...risks.values()].map(({ label, text, first, last, count }) => `
      <div class="risk-line"><strong>${escape(label)} <small>· ${first === last ? timeOf(first) : `${timeOf(first)} a ${timeOf(last)} (${count} horários)`}</small></strong><p>${escape(text)}</p></div>`).join('')}
    ${note ? `<p class="caption">${escape(note)}</p>` : ''}
    ${sourceLink(urls.alerts, 'Ver avisos oficiais da Marinha')}
  </section>`;
}

export function insightCard(insight, open = false) {
  const { title, icon, headline, reading, meaning, action, outlook, state } = insight;
  const level = levels[state] || levels.unknown;
  return `<article class="card insight tone-${state}">
    <div class="insight-head">
      <span class="insight-icon">${marker(icon)}</span>
      <div><h2>${escape(title)}</h2><p>${escape(headline)}</p></div>
      <span class="insight-mark" title="${escape(level.short)}" aria-label="${escape(level.short)}">${marker(level.icon)}</span>
    </div>
    <p class="insight-reading">${escape(reading)}</p>
    <p class="insight-outlook">${marker('arrow-right')}${escape(outlook)}</p>
    <details${open ? ' open' : ''}><summary>Como isso afeta a pescaria</summary><p>${escape(meaning)}</p><p>${escape(action)}</p></details>
  </article>`;
}

export function hourStrip(hours, anchor, label = 'Próximas horas') {
  if (!hours?.length) return '';
  return `<section class="card" aria-label="${escape(label)}">
    <div class="card-title"><div>${marker('clock-4')}<h2>${escape(label)}</h2></div><span class="caption">Toque para detalhes</span></div>
    <div class="hour-strip" tabindex="0" aria-label="Rolagem horizontal por horário">
      ${hours.map((hour, i) => {
        const state = levels[hour.state] || levels.unknown;
        const crossed = i > 0 && hour.time.slice(0, 10) !== hours[i - 1].time.slice(0, 10);
        return `<button type="button" class="hour-tile tone-${hour.state}" data-do="hour:${hour.time}" aria-label="${timeOf(hour.time)}, ${state.label}${finite(hour.score) ? `, ${hour.score}%` : ''}">
          <span class="hour-clock">${hour.time === anchor ? 'Agora' : crossed ? '00h' : timeOf(hour.time)}</span>
          <span class="hour-state">${marker(state.icon)}<strong>${finite(hour.score) ? hour.score : '—'}</strong></span>
          <small>${escape(state.short)}</small>
        </button>`;
      }).join('')}
    </div>
  </section>`;
}

export function weekList(forecast, today, day) {
  const { plan = [], best } = forecast || {};
  return `<div class="week-list">${plan.map((item) => {
    const label = prettyDate(item.date, { day: '2-digit', month: '2-digit' });
    const risky = item.hazardTimes?.length || 0;
    const tone = item.best?.state || (risky ? 'risk' : 'unknown');
    return `<button type="button" class="week-row${item.date === day ? ' active' : ''}" data-do="plan-day:${item.date}" aria-pressed="${item.date === day}">
      <span class="week-date"><strong>${escape(dateName(item.date, today))}</strong><small>${escape(label)}</small></span>
      <span class="week-window"><strong>${item.best ? windowLabel(item.best) : item.scored ? 'Sem boa janela' : risky ? 'Riscos previstos' : 'Sem leitura'}</strong><small>${item.date === best?.date ? 'Melhor dos 7 dias' : risky ? `${risky}h com risco` : ''}</small></span>
      <span class="week-score tone-${tone}">${marker((levels[tone] || levels.unknown).icon)}${item.best?.score ?? '—'}</span>
    </button>`;
  }).join('')}</div>`;
}

export function factorPanel(row) {
  const known = row?.known || [];
  const help = known.filter(({ value }) => value >= 80).sort((a, b) => (b.value - 65) * b.weight - (a.value - 65) * a.weight).slice(0, 4);
  const hurt = [...(row?.hazards || []), ...known.filter(({ value }) => value < 70).sort((a, b) => (65 - a.value) * a.weight - (65 - b.value) * b.weight).slice(0, 4)];
  return `<div class="factor-grid">
    <section class="card factor-box"><h3>${marker('circle-check')} A favor</h3>${help.length ? `<ul>${help.map((f) => `<li><strong>${escape(f.label)}</strong><p>${escape(f.text)}</p></li>`).join('')}</ul>` : '<p class="caption">Nenhum fator destacado.</p>'}</section>
    <section class="card factor-box"><h3>${marker('triangle-alert')} Atenção</h3>${hurt.length ? `<ul>${hurt.map((f) => `<li><strong>${escape(f.label)}</strong><p>${escape(f.text)}</p></li>`).join('')}</ul>` : '<p class="caption">Sem pontos negativos neste horário.</p>'}</section>
  </div>`;
}

export function hourDetail(row) {
  return `${statusChip(row.state)}${finite(row.score) ? `<p class="caption">Índice: <strong>${row.score}%</strong> para planejamento</p>` : ''}
    ${riskCard([row])}${row.missing?.length ? blank(`Faltam ${row.missing.join(', ')}.`) : ''}
    ${factorPanel(row)}
    <p class="caption">${escape(row.lighting || 'Luz sem leitura')} · ${escape(row.lunar || 'Solunar sem leitura')}</p>
    ${actionText(`conditions-hour:${row.time}`, 'Abrir condições deste horário', 'arrow-right', 'primary')}`;
}

export function methodology(forecast, row) {
  const names = { wind: 'Vento', rain: 'Chuva', waves: 'Ondas', current: 'Corrente', tide: 'Maré', light: 'Luz do dia', visibility: 'Visibilidade', lunar: 'Solunar', river: 'Vazão regional' };
  const totalWeight = Object.values(forecast.profile.weights).reduce((sum, weight) => sum + weight, 0);
  const availableWeight = Math.min(row?.coverage || 0, totalWeight);
  const factorCount = row?.known?.length || 0;
  return `<div class="info-list">
    <p>O índice de 0 a 100 compara condições previstas para ajudar no planejamento de <strong>${escape(forecast.profile.label.toLowerCase())}</strong>. Ele <strong>não estima a probabilidade de captura</strong>.</p>
    <div><strong>Cobertura desta leitura</strong><p>${availableWeight} de ${totalWeight} pontos de peso disponíveis (${factorCount} ${factorCount === 1 ? 'fator considerado' : 'fatores considerados'}). Previsões ausentes, antigas ou distantes do ponto podem reduzir a cobertura ou impedir uma nota.</p></div>
    <div><strong>Pesos da modalidade</strong><ul class="method-list">${Object.entries(forecast.profile.weights).map(([id, w]) => `<li><span>${names[id] || id}</span><strong>${w}%</strong><small>${row?.known?.find((f) => f.id === id)?.value ?? '—'}/100</small></li>`).join('')}</ul></div>
    <div><strong>Como interpretar</strong><p>Os fatores disponíveis são combinados pelos pesos acima; luz do dia e sinal solunar são auxiliares. As faixas são critérios editoriais, não limites oficiais nem uma garantia de segurança ou de atividade dos peixes. Riscos críticos suspendem a nota. Confira as condições locais e os avisos oficiais antes de sair.</p></div>
  </div>`;
}

export function solunarBars(hours) {
  const active = (hours || []).filter(({ lunar }) => lunar && lunar !== 'Fora das janelas');
  return active.length
    ? `<div class="lunar-timeline" role="img" aria-label="Linha do tempo solunar do dia">${hours.map(({ lunar }) => `<i class="${lunar === 'Janela maior' ? 'major' : lunar === 'Janela menor' ? 'minor' : ''}"></i>`).join('')}</div><div class="lunar-hours"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>24h</span></div>`
    : blank('Sem janelas solunares calculadas para esta data.');
}
