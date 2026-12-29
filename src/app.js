import {
  spots, urls, officialStations, chmSource, format, compass, condition, distanceKm,
  requestJson, reverseGeocodeRequest, forecastRequest, forecastRows, riverRequest, riverRows,
  pressureDelta3h, tides, astronomy, plusDay, prettyDate, localStamp, minuteLabel, clockMinute,
} from './data.js';
import { marker, escape, button, actionText, sourceLink, blank } from './ui.js';
import { profiles, levels, guideForecast, shiftHours, windowLabel } from './guide.js';
import { conditionInsights } from './insights.js';
import {
  acquireGpsPosition, evaluateAutoRiver, isGpsFavorited,
  parseReverseGeocode, shouldRefreshGpsCache, snapshotGpsFavorite,
} from './location.js';
import { getSpeciesForContext, getBaitsForContext, SPECIES_BY_ID } from './species.js';
import {
  DEFAULT_GEMINI_MODEL, GEMINI_MODELS, build24hActivity, buildLocalAnalysis,
  quickQuestions, answerLocalQuestion, generateGeminiResponse,
} from './ai.js';
import {
  DEFAULT_ALERT_SETTINGS, buildAlertsSummary, getNativeBridgeStatus,
  requestNativeNotificationPermission, sendTestNativeNotification, syncNativeNotifications,
} from './alerts.js';
import { collectMapPoints, destroyMap, mountMap } from './map-view.js';
import {
  activity24hChart, baitsGridMarkup, dateName, factorPanel, homeTidePanel, homeWindowsPanel,
  hourDetail, hourStrip, insightCard, liveMetricsStrip, methodology, modalityTilesPanel,
  potentialHeroCard, profileOptions, riskCard, shortDateLabel, solunarBars, speciesGridMarkup,
  statusChip, weekList,
} from './guide-view.js';

const $ = (q) => document.querySelector(q);
const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`mare-${key}`)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(`mare-${key}`, JSON.stringify(value)); return true; } catch { return false; } };
const units = (value, unit, digits = 1) => (Number.isFinite(value) ? `${format(value, digits)} <small>${unit}</small>` : '—');

const NAV_PAGES = [
  ['home', 'Início', 'home'],
  ['forecast', 'Previsão', 'cloud-sun'],
  ['ai', 'Pesca IA', 'fish'],
  ['journal', 'Diário', 'book-open'],
  ['more', 'Mais', 'layout-grid'],
];

const cached = read('forecast', {});
const custom = read('places', []);
let favorites = read('favorites', []).filter((id) => id !== 'gps');
let records = read('catches', []);
let gpsPlace = read('gps', null);
let selectedId = read('selected', 'gps') || 'gps';
const storedProfile = read('profile', 'beach');
let userProfileId = Object.hasOwn(profiles, storedProfile) ? storedProfile : 'beach';
let autoProfile = null;
const manualOverridePlaces = new Set();
let targetSpeciesId = read('target-species', null);
let settings = {
  geminiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  ...DEFAULT_ALERT_SETTINGS,
  ...read('settings', {}),
};

const allPlaces = () => [...spots, ...custom];
const resolveSelectedPlace = () => {
  if (selectedId === 'gps') return gpsPlace || null;
  return allPlaces().find(({ id }) => id === selectedId) || gpsPlace || null;
};
let place = resolveSelectedPlace();

const effectiveProfileId = () => autoProfile || userProfileId;

let page = 'home';
let forecastTab = 'weather'; // 'weather' | 'tide' | 'moon' | 'week'
let weatherMetric = '';
let tideMode = 'auto';
let tideView = 'day';
let moonView = 'day';
let aiSubTab = 'summary'; // 'summary' | 'conditions' | 'species' | 'baits' | 'strategy'
let pickedHour = null;
let locating = 'idle'; // 'idle' | 'searching' | 'failed'
let locationError = '';
let lastGpsCheckAt = 0;
let liveFailure = {};
let lastRequest = 0;
let forecastRevision = 0;
let loading = false;
let toastTimer;

// Hybrid AI runtime state
let aiRemoteAnalysis = { key: '', text: '', source: 'local', loading: false, note: '' };
let aiChatHistory = [];
let aiChatBusy = false;

// Map runtime state
let mapFilter = 'all';
let mapDarkTiles = true;
let mapSelectedPoint = null;
let mapInstance = null;

const zone = () => place?.zone
  || cached[place?.id]?.weather?.data?.timezone
  || cached[place?.id]?.marine?.data?.timezone
  || Intl.DateTimeFormat().resolvedOptions().timeZone
  || 'UTC';
const clock = () => localStamp(new Date(), zone());
const today = () => clock().slice(0, 10);
let day = today();

const forecastMap = new WeakMap();
const rows = (type) => {
  if (!place) return [];
  const item = cached[place.id]?.[type]?.data;
  if (!item) return [];
  if (!forecastMap.has(item)) forecastMap.set(item, forecastRows(item));
  return forecastMap.get(item);
};
const actualRows = (type) => rows(type).filter(({ time }) => time.startsWith(day));
const dayHour = () => pickedHour || (day === today() ? clock().slice(11, 13) : '12');

let previousGuide;
function guide() {
  if (!place) return null;
  const time = clock();
  const store = cached[place.id] || {};
  const profId = effectiveProfileId();
  const key = [place.id, zone(), day, time, profId, forecastRevision].join('|');
  if (previousGuide?.key === key) return previousGuide.forecast;
  const forecast = guideForecast({
    place,
    zone: zone(),
    profileId: profId,
    weather: rows('weather'),
    marine: rows('marine'),
    river: riverRows(store.river?.data),
    weatherEntry: store.weather,
    marineEntry: store.marine,
    riverEntry: store.river,
    now: Date.now(),
    current: time,
    selected: day,
  });
  previousGuide = { key, forecast };
  return forecast;
}

const referenceTime = () => `${day}T${dayHour()}:00`;
const referenceRow = (forecast) => forecast?.rows?.get(referenceTime()) || { state: 'unknown', hazards: [], missing: [], known: [], weather: {}, marine: {} };
const localCaption = () => (day === today() && !pickedHour ? `Agora · ${dayHour()}h` : `${dateName(day, today())} · ${dayHour()}h`);

function currentPressureDelta() {
  const weatherList = rows('weather');
  return pressureDelta3h(weatherList, referenceTime());
}

function getZoneOffsetMinutes() {
  if (!place) return -180;
  try {
    const nowDate = new Date();
    const localStr = localStamp(nowDate, zone());
    const localAsUtc = Date.parse(`${localStr}:00Z`);
    return Math.round((localAsUtc - nowDate.getTime()) / 60000);
  } catch {
    return -180;
  }
}

function currentAlertsSummary(forecast) {
  return buildAlertsSummary(forecast, {
    place,
    profile: forecast?.profile || profiles[effectiveProfileId()],
    liveFailure,
    autoProfile,
    settings,
    now: Date.now(),
    zoneOffsetMinutes: getZoneOffsetMinutes(),
  });
}

function maybeSyncNotifications(forecast) {
  if (!forecast || !settings?.notifyEnabled) return;
  const summary = currentAlertsSummary(forecast);
  syncNativeNotifications(summary, settings);
}

function persistForecastCache() {
  const latest = (item) => Math.max(item.weather?.stamp || 0, item.marine?.stamp || 0, item.river?.stamp || 0);
  const recent = Object.entries(cached).sort(([, a], [, b]) => latest(b) - latest(a)).slice(0, 12);
  write('forecast', Object.fromEntries(recent));
}

function toast(message) {
  const view = $('#toast');
  if (!view) return;
  view.textContent = message;
  view.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { view.hidden = true; }, 3500);
}

function nearestSpotLabel(lat, lon, maxKm = 30) {
  let best = null;
  let bestDist = maxKm;
  for (const spot of allPlaces()) {
    if (!Number.isFinite(spot?.lat) || !Number.isFinite(spot?.lon)) continue;
    const d = distanceKm(lat, lon, spot.lat, spot.lon);
    if (d < bestDist) {
      bestDist = d;
      best = spot;
    }
  }
  if (!best) return null;
  const label = best.region || best.name;
  return {
    name: bestDist <= 3 ? label : `Próx. a ${label}`,
    region: bestDist <= 3 ? (best.region || 'Ponto por GPS') : `~${Math.round(bestDist)} km · GPS`,
  };
}

async function resolveCityNameAsync(lat, lon, targetGpsStamp) {
  let parsed = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const payload = await reverseGeocodeRequest(lat, lon);
      parsed = parseReverseGeocode(payload);
      if (parsed.resolved) break;
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
    }
  }

  if (!gpsPlace) return;
  // Accept result if it matches the latest GPS stamp OR the current fix is still nearby (<= 2 km)
  // so Stage 2 GPS refinement doesn't discard an in-flight reverse geocode for the same city.
  const sameFix = gpsPlace.updatedAt === targetGpsStamp;
  const stillNearby = Number.isFinite(gpsPlace.lat) && Number.isFinite(gpsPlace.lon)
    && distanceKm(gpsPlace.lat, gpsPlace.lon, lat, lon) <= 2;
  if (!sameFix && !stillNearby) return;

  if (parsed?.resolved) {
    gpsPlace = {
      ...gpsPlace,
      name: parsed.name,
      region: parsed.region,
      geocodedLat: lat,
      geocodedLon: lon,
      geocodedAt: Date.now(),
    };
    write('gps', gpsPlace);
    if (selectedId === 'gps') {
      place = gpsPlace;
      render();
    }
    return;
  }

  // Offline / API failure fallback: keep existing resolved name if still close,
  // otherwise label using the nearest known spot instead of bare "Minha localização".
  const hasRealName = gpsPlace.name && gpsPlace.name !== 'Minha localização' && !gpsPlace.name.startsWith('Próx. a ');
  if (!hasRealName) {
    const nearby = nearestSpotLabel(lat, lon, 30);
    if (nearby) {
      gpsPlace = { ...gpsPlace, name: nearby.name, region: nearby.region };
      write('gps', gpsPlace);
      if (selectedId === 'gps') {
        place = gpsPlace;
        render();
      }
    }
  }
}

function applyGpsPosition(pos, { forceRefresh = false } = {}) {
  const prev = gpsPlace;
  const cacheStamp = cached.gps?.weather?.stamp || 0;
  const decision = shouldRefreshGpsCache(prev, { lat: pos.lat, lon: pos.lon }, cacheStamp, Date.now());
  const nowMs = Date.now();
  const movedEnough = !prev || decision.movedKm > 1;
  // Keep previously resolved city name while refreshing if the fix only shifted slightly (<= 5 km)
  const keepName = Boolean(prev?.name && prev.name !== 'Minha localização' && decision.movedKm <= 5);

  gpsPlace = {
    id: 'gps',
    name: keepName ? prev.name : 'Minha localização',
    region: keepName ? prev.region : 'Ponto por GPS',
    lat: pos.lat,
    lon: pos.lon,
    zone: movedEnough ? null : (prev?.zone || null),
    accuracy: pos.accuracy,
    updatedAt: nowMs,
    geocodedLat: keepName ? prev.geocodedLat : undefined,
    geocodedLon: keepName ? prev.geocodedLon : undefined,
    geocodedAt: keepName ? prev.geocodedAt : undefined,
  };
  write('gps', gpsPlace);
  locating = 'idle';
  locationError = '';
  lastGpsCheckAt = nowMs;

  if (selectedId !== 'gps' && !forceRefresh) return;
  place = gpsPlace;

  if (decision.shouldInvalidate || forceRefresh) {
    if (movedEnough) {
      delete cached.gps;
      manualOverridePlaces.delete('gps');
      autoProfile = null;
      forecastRevision++;
    }
    refresh();
  } else {
    render();
  }

  if (decision.shouldGeocode || forceRefresh) {
    resolveCityNameAsync(pos.lat, pos.lon, nowMs);
  }
}

async function locateAuto({ openPickerOnFail = false, forceRefresh = false } = {}) {
  if (!navigator.geolocation) {
    locating = 'failed';
    locationError = 'GPS indisponível neste aparelho. Escolha uma cidade ou informe as coordenadas.';
    render();
    if (openPickerOnFail && !place) showPlaces(locationError);
    return;
  }

  if (!place) {
    locating = 'searching';
    locationError = '';
    render();
  }

  try {
    const pos = await acquireGpsPosition(navigator.geolocation);
    applyGpsPosition(pos, { forceRefresh });
    if (pos.refinedPromise) {
      pos.refinedPromise.then((refined) => {
        if (!refined || selectedId !== 'gps') return;
        const decision = shouldRefreshGpsCache(gpsPlace, { lat: refined.lat, lon: refined.lon }, cached.gps?.weather?.stamp || 0, Date.now());
        if (decision.movedKm > 1) applyGpsPosition(refined, { forceRefresh: false });
      });
    }
  } catch (err) {
    locating = 'failed';
    locationError = err?.code === 1
      ? 'Permissão de localização negada. Busque sua cidade ou permita o GPS nas configurações.'
      : 'Não foi possível obter o sinal do GPS agora. Escolha uma cidade ou tente novamente.';
    render();
    if (openPickerOnFail && !place) showPlaces(locationError);
  }
}

async function refresh() {
  if (!place) return;
  const target = place;
  const id = ++lastRequest;
  const todayBefore = today();
  loading = true;
  liveFailure = {};
  render();

  const wantsRiver = effectiveProfileId() === 'river';
  const requests = [
    ['weather', forecastRequest(target, false)],
    [wantsRiver ? 'river' : 'marine', wantsRiver ? riverRequest(target) : forecastRequest(target, true)],
  ];
  const results = await Promise.allSettled(requests.map(([, req]) => req));
  const targetCache = cached[target.id] || {};
  let receivedMarine = null;
  let marineFailed = false;
  let weatherFailed = false;

  results.forEach((result, index) => {
    const type = requests[index][0];
    const data = result.status === 'fulfilled' ? result.value : null;
    if (data?.[type === 'river' ? 'daily' : 'hourly']?.time?.length) {
      if (id === lastRequest || !targetCache[type]) {
        targetCache[type] = { data, stamp: Date.now() };
        forecastRevision++;
      }
      if (type === 'marine') receivedMarine = data;
    } else if (id === lastRequest) {
      liveFailure[type] = true;
      if (type === 'marine') marineFailed = true;
      if (type === 'weather') weatherFailed = true;
    }
  });

  if (Object.keys(targetCache).length) cached[target.id] = targetCache;
  persistForecastCache();
  if (id !== lastRequest) return;

  // Reversible inland auto-River detection
  if (receivedMarine || target.id === 'saofrancisco') {
    const prevAuto = autoProfile;
    const riverCheck = evaluateAutoRiver({
      userProfileId,
      placeId: target.id,
      lat: target.lat,
      lon: target.lon,
      marineData: receivedMarine || targetCache.marine?.data || null,
      marineFailed,
      weatherFailed,
      manualOverride: manualOverridePlaces.has(target.id),
    });
    autoProfile = riverCheck.autoProfile;
    if (autoProfile === 'river' && prevAuto !== 'river') {
      forecastRevision++;
      toast('Longe do mar — ajustado para modalidade Rio.');
      try {
        const rData = await riverRequest(target);
        if (rData?.daily?.time?.length && id === lastRequest) {
          targetCache.river = { data: rData, stamp: Date.now() };
          cached[target.id] = targetCache;
          persistForecastCache();
          forecastRevision++;
        }
      } catch { /* fallback gracefully */ }
    } else if (prevAuto === 'river' && autoProfile === null) {
      forecastRevision++;
      toast(`No litoral — voltou para ${profiles[userProfileId]?.label || 'Praia'}.`);
    }
  }

  if (day === todayBefore) day = today();
  loading = false;
  render();
  maybeSyncNotifications(guide());
}

function headerMarkup() {
  const isSub = ['ai', 'forecast', 'map', 'alerts', 'journal', 'more'].includes(page);
  if (isSub && page !== 'journal' && page !== 'more') {
    const titles = {
      ai: 'Análise de Pesca',
      forecast: 'Previsão Completa',
      map: 'Mapa de Pontos',
      alerts: 'Alertas e Janelas',
    };
    return `<div class="sub-header wrap">
      ${['map', 'alerts'].includes(page) ? `<button type="button" class="icon-button" data-do="${page === 'map' ? 'page:more' : 'page:home'}" aria-label="Voltar">${marker('arrow-left')}</button>` : '<span aria-hidden="true"></span>'}
      <div class="sub-header-title">
        <h1>${titles[page] || 'Maré de Linha'}</h1>
        ${place ? `<button type="button" class="sub-header-loc" data-do="places">${marker('map-pin')}<span>${escape(place.name)}</span></button>` : ''}
      </div>
      <button type="button" class="icon-button" data-do="places" aria-label="Trocar ponto">${marker('map-pin')}</button>
    </div>`;
  }

  const forecast = guide();
  const alerts = forecast ? currentAlertsSummary(forecast) : { badgeCount: 0, badgeTone: 'none' };
  const badgeHtml = alerts.badgeCount > 0
    ? `<span class="bell-badge tone-${alerts.badgeTone}" aria-label="${alerts.badgeCount} alertas">${alerts.badgeCount}</span>`
    : '';
  return `<div class="top wrap">
    <button type="button" class="brand" data-do="page:home" aria-label="Maré de Linha, início">
      <span class="brand-mark">${marker('fish')}</span>
      <span class="brand-text">
        <span class="brand-name">Maré <em>de Linha</em></span>
        <span class="brand-tag">Previsão • Condições • Estratégia</span>
      </span>
    </button>
    <div class="top-actions">
      <button type="button" class="icon-button" data-do="page:alerts" aria-label="Alertas e janelas do dia">${marker(alerts.badgeTone === 'risk' ? 'bell-ring' : 'bell')}${badgeHtml}</button>
      <button type="button" class="icon-button" data-do="settings" aria-label="Configurações">${marker('settings')}</button>
    </div>
  </div>`;
}

function navBar() {
  const activeNav = page === 'map' ? 'more' : (page === 'alerts' ? 'home' : page);
  const activeIdx = Math.max(0, NAV_PAGES.findIndex(([id]) => id === activeNav));
  return `<div class="nav-wrap" data-active-idx="${activeIdx}"><span class="nav-slider" aria-hidden="true"></span>${NAV_PAGES.map(([id, label, icon]) => `
    <button type="button" class="nav-item${id === activeNav ? ' active' : ''}" data-do="page:${id}" ${id === activeNav ? 'aria-current="page"' : ''}>
      <span class="nav-icon">${marker(icon)}</span><span class="nav-label">${label}</span>
    </button>`).join('')}</div>`;
}

function syncNavBar() {
  const nav = $('#nav');
  if (!nav) return;
  const wrap = nav.querySelector('.nav-wrap');
  if (!wrap) {
    nav.innerHTML = navBar();
    return;
  }
  const activeNav = page === 'map' ? 'more' : (page === 'alerts' ? 'home' : page);
  const activeIdx = Math.max(0, NAV_PAGES.findIndex(([id]) => id === activeNav));
  wrap.dataset.activeIdx = String(activeIdx);
  wrap.querySelectorAll('.nav-item').forEach((btn) => {
    const isActive = btn.dataset.do === `page:${activeNav}`;
    btn.classList.toggle('active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

function isCurrentFavorite() {
  if (!place) return false;
  if (place.id === 'gps') return isGpsFavorited(gpsPlace, allPlaces(), favorites);
  return favorites.includes(place.id);
}

function bootLocationScreen() {
  if (locating === 'failed') {
    return `<section class="card gps-boot-card">
      <div class="gps-pulse">${marker('map-pin')}</div>
      <h1>Escolha seu ponto de pesca</h1>
      <p>${escape(locationError || 'Não foi possível detectar sua localização automaticamente.')}</p>
      <div class="gps-boot-actions">
        <button type="button" class="primary" data-do="retry-gps">${marker('locate-fixed')}Tentar GPS novamente</button>
        <button type="button" class="secondary" data-do="places">${marker('search')}Buscar cidade</button>
      </div>
    </section>`;
  }
  return `<section class="card gps-boot-card">
    <div class="gps-pulse">${marker('locate-fixed')}</div>
    <h1>Buscando sua localização…</h1>
    <p>Vamos carregar a previsão, maré e estratégia diretamente para onde você está.</p>
    <div class="gps-boot-actions">
      <button type="button" class="secondary" data-do="places">${marker('search')}Escolher cidade manualmente</button>
    </div>
  </section>`;
}

function hourSliderMarkup() {
  const h = Number(dayHour());
  const isNow = day === today() && !pickedHour;
  return `<div class="hour-slider-card">
    <div class="hour-slider-head">
      <span class="hour-slider-label">${marker('clock-4')}<span>Horário:</span> <strong>${String(h).padStart(2, '0')}h</strong>${isNow ? ' · Agora' : ''}</span>
      ${!isNow && day === today() ? `<button type="button" class="hour-slider-reset" data-do="hour-now">Voltar para agora</button>` : ''}
    </div>
    <input type="range" class="hour-slider-input" min="0" max="23" step="1" value="${h}" data-hour-slider aria-label="Selecionar horário da previsão">
    <div class="hour-slider-ticks" aria-hidden="true"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>23h</span></div>
  </div>`;
}

function showCalendarDialog(monthStr = day.slice(0, 7)) {
  const [yr, mo] = monthStr.split('-').map(Number);
  const firstDow = new Date(yr, mo - 1, 1).getDay();
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const prevMonth = mo === 1 ? `${yr - 1}-12` : `${yr}-${String(mo - 1).padStart(2, '0')}`;
  const nextMonth = mo === 12 ? `${yr + 1}-01` : `${yr}-${String(mo + 1).padStart(2, '0')}`;
  const monthLabel = new Date(yr, mo - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const nowStr = today();
  const blanks = Array.from({ length: firstDow }, () => '<span class="mini-cal-empty" aria-hidden="true"></span>').join('');
  const dayBtns = Array.from({ length: daysInMonth }, (_, i) => {
    const d = `${monthStr}-${String(i + 1).padStart(2, '0')}`;
    const cls = `mini-cal-day${d === nowStr ? ' is-today' : ''}${d === day ? ' is-selected' : ''}`;
    return `<button type="button" class="${cls}" data-do="cal-pick:${d}" aria-label="${prettyDate(d, { day: 'numeric', month: 'long', year: 'numeric' })}"${d === day ? ' aria-current="date"' : ''}>${i + 1}</button>`;
  }).join('');
  openDialog('Escolher data', `<div class="mini-cal">
    <div class="mini-cal-head">
      ${button(`cal-month:${prevMonth}`, 'Mês anterior', 'chevron-left', '')}
      <strong>${escape(monthLabel)}</strong>
      ${button(`cal-month:${nextMonth}`, 'Próximo mês', 'chevron-right', '')}
    </div>
    <div class="mini-cal-weekdays" aria-hidden="true"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>
    <div class="mini-cal-grid">${blanks}${dayBtns}</div>
    <div class="form-actions">${actionText('date-today', 'Voltar para hoje', 'calendar-days', 'secondary')}</div>
  </div>`);
}

function homeScreen() {
  if (!place) return bootLocationScreen();
  const forecast = guide();
  const row = referenceRow(forecast);
  const pDelta = currentPressureDelta();
  const isFav = isCurrentFavorite();
  const hazards = forecast.selectedPlan?.hazardTimes || [];

  return `<div class="home-hero-band">
    <div class="loc-date-strip">
      <button type="button" class="loc-btn" data-do="places" aria-label="Escolher ponto de pesca">
        ${marker(selectedId === 'gps' ? 'locate-fixed' : 'map-pin')}
        <span>${escape(place.name)}</span>
      </button>
      <div class="loc-strip-right">
        <button type="button" class="date-chip" data-do="date">${escape(shortDateLabel(day))}</button>
        <button type="button" class="mini-action${isFav ? ' active' : ''}" data-do="favorite" aria-label="${isFav ? 'Remover dos favoritos' : 'Salvar nos favoritos'}" aria-pressed="${isFav}">${marker('star')}</button>
        <button type="button" class="mini-action" data-do="refresh" aria-label="Atualizar previsão" ${loading ? 'disabled' : ''}>${marker('refresh-cw')}</button>
      </div>
    </div>
    <div data-live-hero>${potentialHeroCard(row, forecast, localCaption(), loading, pDelta)}</div>
    ${hourSliderMarkup()}
  </div>
  <div class="home-stack" data-live-home>
    ${autoProfile === 'river' ? `<p class="data-note">${marker('waves')}<span>Ponto longe do mar — modo Rio ativado automaticamente. <button type="button" class="text-button" data-do="profiles">Alterar</button></span></p>` : ''}
    ${hazards.length ? riskCard(hazards) : ''}
    ${homeWindowsPanel(forecast.selectedPlan)}
    ${modalityTilesPanel(effectiveProfileId())}
    ${homeTidePanel(forecast, row)}
    ${liveMetricsStrip(row, forecast, pDelta)}
  </div>`;
}

function datesBar(withHour = true) {
  return `<div class="datebar">
    <div class="date-main">
      <button data-do="date" class="date-label" type="button">
        ${marker('calendar-days')}
        <span>${escape(dateName(day, today()))}<small>${escape(prettyDate(day, { day: 'numeric', month: 'long', year: 'numeric' }))}</small></span>
      </button>
    </div>
    <div class="date-controls">
      ${withHour ? `<button type="button" data-do="choose-hour">${marker('clock-4')}${dayHour()}h</button>` : ''}
      ${button('prev', 'Dia anterior', 'chevron-left', '')}
      ${button('next', 'Próximo dia', 'chevron-right', '')}
    </div>
  </div>${withHour ? hourSliderMarkup() : ''}`;
}

function tableMarkup(columns, entries) {
  if (!entries.length) return blank('Sem previsão disponível para este dia.');
  return `<div class="rows" tabindex="0" role="region" aria-label="Tabela de dados"><table><thead><tr>${columns.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
    <tbody>${entries.map((values) => `<tr>${values.map((v, i) => (i === 0 ? `<th scope="row">${v}</th>` : `<td>${v}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function graphSvg(data, caption, dots = [], digits = 1) {
  const valid = data.filter(({ value }) => Number.isFinite(value));
  if (valid.length < 2) return blank('Sem dados suficientes para o gráfico neste dia.');
  const all = valid.concat(dots);
  const lo = Math.min(...all.map(({ value }) => value));
  const hi = Math.max(...all.map(({ value }) => value));
  const span = Math.max(hi - lo, 10 ** -digits);
  const bottom = lo - span * 0.08;
  const top = hi + span * 0.08;
  const x = (min) => 38 + (min / 1440) * 304;
  const y = (val) => 112 - ((val - bottom) / (top - bottom)) * 94;
  const d = valid.map((p, i) => `${i ? 'L' : 'M'}${x(p.minute).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const first = valid[0];
  const last = valid[valid.length - 1];
  return `<svg class="chart" viewBox="0 0 356 136" role="img" aria-label="${escape(caption)}">
    <defs><linearGradient id="cf-dark" x2="0" y2="1"><stop stop-color="#38bdf8" stop-opacity=".4"/><stop offset="1" stop-color="#38bdf8" stop-opacity=".02"/></linearGradient></defs>
    ${[hi, (hi + lo) / 2, lo].map((v) => `<text x="1" y="${(y(v) + 3).toFixed(1)}">${format(v, digits)}</text><line class="chart-axis" x1="38" x2="342" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('')}
    <path d="${d} L${x(last.minute).toFixed(1)},112 L${x(first.minute).toFixed(1)},112 Z" fill="url(#cf-dark)"/>
    <path class="chart-line" d="${d}"/>
    ${dots.map(({ minute, value }) => `<circle class="chart-dot" cx="${x(minute).toFixed(1)}" cy="${y(value).toFixed(1)}" r="3.8"/>`).join('')}
    ${[0, 360, 720, 1080, 1440].map((v) => `<text x="${x(v).toFixed(1)}" y="130" text-anchor="middle">${v === 1440 ? '24h' : `${String(v / 60).padStart(2, '0')}h`}</text>`).join('')}
  </svg>`;
}

function guideWeatherAt(forecast, time) {
  return forecast.rows.get(time) || {
    weather: rows('weather').find((x) => x.time === time) || {},
    marine: forecast.profile.wave && forecast.nearMarine ? rows('marine').find((x) => x.time === time) || {} : {},
  };
}

function insightsFor(forecast, row, tide = forecast.tide) {
  const previous = guideWeatherAt(forecast, shiftHours(row.time, -3));
  const next = guideWeatherAt(forecast, shiftHours(row.time, 3));
  return conditionInsights(row, next, previous, forecast.profile, tide, day === today() && !pickedHour ? clockMinute(clock().slice(11)) : Number(dayHour()) * 60);
}

function forecastScreen() {
  if (!place) return bootLocationScreen();
  const forecast = guide();
  const row = referenceRow(forecast);
  const tabs = [['weather', 'Tempo'], ['tide', 'Marés'], ['moon', 'Sol e Lua'], ['week', '7 Dias']];
  const tabsHtml = `<div class="sub-tabs" role="tablist">${tabs.map(([id, label]) => `
    <button type="button" class="sub-tab${forecastTab === id ? ' active' : ''}" role="tab" aria-selected="${forecastTab === id}" data-do="forecast-tab:${id}">${label}</button>`).join('')}</div>`;

  let body = '';
  if (forecastTab === 'weather') {
    const isRiver = !forecast.profile.wave;
    const allInsights = insightsFor(forecast, row);
    const chosen = allInsights.filter(({ id }) => (isRiver ? ['wind', 'rain', 'river', 'pressure', 'air'] : ['wind', 'rain', 'waves', 'current', 'pressure', 'water']).includes(id));
    const metricOptions = isRiver
      ? [['wind_speed_10m', 'Vento (km/h)'], ['precipitation_probability', 'Chuva (%)'], ['pressure_msl', 'Pressão (hPa)'], ['temperature_2m', 'Ar (°C)']]
      : [['wind_speed_10m', 'Vento (km/h)'], ['wave_height', 'Ondas (m)'], ['precipitation_probability', 'Chuva (%)'], ['pressure_msl', 'Pressão (hPa)']];
    const [mKey, mLabel] = metricOptions.find(([k]) => k === weatherMetric) || metricOptions[0];
    const mSource = mKey === 'wave_height' ? 'marine' : 'weather';
    const chartData = actualRows(mSource).map((r) => ({ minute: clockMinute(r.time.slice(11)), value: r[mKey] }));
    const hourlyW = actualRows('weather');
    body = `${datesBar(true)}<div data-live-insights>${riskCard([row])}
      <div class="insight-grid">${chosen.map((item) => insightCard(item)).join('')}</div></div>
      <section class="card">
        <div class="card-title"><div>${marker('activity')}<h2>${escape(mLabel)}</h2></div></div>
        <div class="wide-buttons">${metricOptions.map(([k, l]) => `<button type="button" class="pill${mKey === k ? ' active' : ''}" data-do="weather-metric:${k}">${l}</button>`).join('')}</div>
        ${graphSvg(chartData, `${mLabel} ao longo do dia`)}
      </section>
      <section class="card">
        <div class="card-title"><div>${marker('clock-4')}<h2>Tabela horária</h2></div></div>
        ${tableMarkup(['Hora', 'Tempo', 'Ar °C', 'Vento', 'Raj.', 'Dir.', 'Chuva', 'mm'], hourlyW.map((r) => [
          r.time.slice(11, 16), condition(r.weather_code), format(r.temperature_2m), format(r.wind_speed_10m, 0),
          format(r.wind_gusts_10m, 0), compass(r.wind_direction_10m), units(r.precipitation_probability, '%', 0), format(r.precipitation),
        ]))}
      </section>`;
  } else if (forecastTab === 'tide') {
    if (!forecast.profile.wave) {
      const daily = riverRows(cached[place.id]?.river?.data).filter(({ time }) => time >= today());
      body = `${datesBar(false)}<section class="card">
        <div class="card-title"><div>${marker('waves')}<h2>Vazão diária regional (Rio)</h2></div></div>
        <p class="caption">No modo Rio não aplicamos maré oceânica. Média diária UTC do modelo GloFAS.</p>
        ${tableMarkup(['Data (UTC)', 'Vazão (m³/s)'], daily.map(({ time, value }) => [prettyDate(time, { day: 'numeric', month: 'short' }), format(value, 0)]))}
      </section>`;
    } else {
      const marine = forecast.nearMarine ? rows('marine') : [];
      const datum = tides(place, day, marine, tideMode);
      const first = `${day.slice(0, 7)}-01`;
      const monthDates = Array.from({ length: 31 }, (_, i) => plusDay(first, i)).filter((d) => d.slice(0, 7) === day.slice(0, 7));
      const modelDays = Array.from({ length: 7 }, (_, i) => plusDay(today(), i));
      const listDates = datum.official ? monthDates : modelDays;
      body = `${datesBar(true)}
        ${officialStations[place.id]?.table?.[day] ? `<div class="wide-buttons"><button type="button" class="pill${tideMode === 'auto' ? ' active' : ''}" data-do="tide-mode:auto">Tábua oficial</button><button type="button" class="pill${tideMode === 'model' ? ' active' : ''}" data-do="tide-mode:model">Modelo oceânico</button></div>` : ''}
        <div class="wide-buttons"><button type="button" class="pill${tideView === 'day' ? ' active' : ''}" data-do="tide-view:day">Curva do dia</button><button type="button" class="pill${tideView === 'period' ? ' active' : ''}" data-do="tide-view:period">${datum.official ? 'Tábua do mês' : '7 dias'}</button></div>
        ${tideView === 'day'
          ? `<section class="card">
              <div class="card-title"><div>${marker('waves')}<h2>Curva de maré</h2></div><span class="badge${datum.official ? ' good' : ''}">${datum.official ? 'CHM oficial' : 'Estimativa'}</span></div>
              <p class="caption">${escape(datum.datum)}</p>
              ${homeTideSvg(datum)}
              ${datum.items.length ? `<div class="tide-items">${datum.items.map((item) => `<div class="tide-item">${marker(item.type === 'high' ? 'arrow-up-right' : item.type === 'low' ? 'arrow-down-right' : 'waves')}<div><strong>${minuteLabel(item.minute)} · ${format(item.value, 2)} m</strong>${item.type === 'high' ? 'Preamar' : item.type === 'low' ? 'Baixa-mar' : 'Extremo'}</div></div>`).join('')}</div>` : ''}
            </section>`
          : `<section class="card"><div class="card-title"><div>${marker('calendar-days')}<h2>${datum.official ? 'Tábua mensal' : 'Extremos (7 dias)'}</h2></div></div>
              ${tableMarkup(['Data', 'Horários e alturas'], listDates.map((d) => [escape(prettyDate(d, { day: '2-digit', month: '2-digit', weekday: 'short' })), tides(place, d, marine, tideMode).items.map((it) => `${minuteLabel(it.minute)} ${it.type === 'high' ? '↑' : '↓'} ${format(it.value, 2)} m`).join(' · ') || '—']))}
            </section>`}`;
    }
  } else if (forecastTab === 'moon') {
    const sky = forecast.sky || {};
    const first = `${day.slice(0, 7)}-01`;
    const monthDays = moonView === 'month' ? Array.from({ length: 31 }, (_, i) => plusDay(first, i)).filter((d) => d.slice(0, 7) === day.slice(0, 7)) : [];
    body = `${datesBar(true)}
      <div class="detail-grid">
        <section class="card"><div class="card-title"><div>${marker('sun')}<h2>${escape(row.lighting || 'Luz do dia')}</h2></div></div><div class="trend"><div class="stat"><small>Nascer</small><strong>${sky.sunUp || '—'}</strong></div><div class="stat"><small>Pôr do Sol</small><strong>${sky.sunDown || '—'}</strong></div></div></section>
        <section class="card"><div class="card-title"><div>${marker('moon')}<h2>Lua ${escape((sky.phase || '—').toLowerCase())}</h2></div></div><div class="trend"><div class="stat"><small>Nascer</small><strong>${sky.moonUp || '—'}</strong></div><div class="stat"><small>Pôr</small><strong>${sky.moonDown || '—'}</strong></div><div class="stat"><small>Iluminação</small><strong>${units(sky.illumination, '%', 0)}</strong></div></div></section>
      </div>
      <section class="card">
        <div class="card-title"><div>${marker('moon-star')}<h2>Janelas solunares</h2></div><span class="badge">${escape(row.lunar || 'Solunar')}</span></div>
        <div class="wide-buttons"><button type="button" class="pill${moonView === 'day' ? ' active' : ''}" data-do="moon-view:day">Dia</button><button type="button" class="pill${moonView === 'month' ? ' active' : ''}" data-do="moon-view:month">Mês</button></div>
        ${moonView === 'month'
          ? tableMarkup(['Dia', 'Fase', 'Maiores', 'Menores'], monthDays.map((d) => {
            const s = astronomy(place, d, zone());
            return [prettyDate(d, { day: 'numeric', month: 'short' }), escape(s.phase), s.events.filter((e) => e.major).map((e) => `${e.from}–${e.to}`).join(' · ') || '—', s.events.filter((e) => !e.major).map((e) => `${e.from}–${e.to}`).join(' · ') || '—'];
          }))
          : `${solunarBars(forecast.hours(day))}<div class="lunar-legend"><span><i class="major"></i>Maior (±60m)</span><span><i class="minor"></i>Menor (±30m)</span></div>${(sky.events || []).length ? `<ul class="solunar-list">${sky.events.map((e) => `<li><span>${statusChip(e.major ? 'good' : 'regular', e.major ? 'Janela maior' : 'Janela menor')}<small>${escape(e.name)}</small></span><strong>${e.from}–${e.to}</strong></li>`).join('')}</ul>` : ''}`}
      </section>`;
  } else {
    body = `${weekList(forecast, today(), day)}${hourStrip(forecast.hours(day), day === today() && !pickedHour ? referenceTime() : '', `${dateName(day, today())} por hora`)}${factorPanel(row)}`;
  }

  return `${tabsHtml}${body}`;
}

function getAiContext(forecast) {
  const row = referenceRow(forecast);
  const profId = effectiveProfileId();
  const rankedSpecies = getSpeciesForContext({ place, profileId: profId, row, forecast, limit: 10 });
  const targetSpecies = rankedSpecies.find((sp) => sp.id === targetSpeciesId) || null;
  const baits = getBaitsForContext({ profileId: profId, speciesId: targetSpecies?.id || null, rankedSpecies, row, limit: 6 });
  const activity24h = build24hActivity(forecast, day);
  return {
    place,
    profile: forecast.profile,
    profileId: profId,
    row,
    forecast,
    rankedSpecies,
    targetSpecies,
    baits,
    activity24h,
  };
}

function aiScreen() {
  if (!place) return bootLocationScreen();
  const forecast = guide();
  const ctx = getAiContext(forecast);
  const localAnalysis = buildLocalAnalysis(ctx);
  const hasKey = Boolean(settings.geminiKey?.trim());
  const remoteKey = [place.id, day, ctx.profileId, ctx.targetSpecies?.id || '', settings.geminiModel].join('|');
  const useRemote = hasKey && aiRemoteAnalysis.key === remoteKey && aiRemoteAnalysis.source === 'gemini' && aiRemoteAnalysis.text;
  const analysisText = useRemote ? aiRemoteAnalysis.text : localAnalysis.summary;
  const sourceBadge = useRemote ? '<span class="ai-badge gemini">GEMINI</span>' : '<span class="ai-badge">LOCAL</span>';

  const profId = effectiveProfileId();
  const thirdId = ['river', 'mangrove', 'estuary'].includes(profId) ? profId : 'estuary';
  const modPills = [
    ['beach', 'Praia', 'umbrella'],
    ['rocks', 'Costão', 'mountain'],
    [thirdId, thirdId === 'river' ? 'Rio' : thirdId === 'mangrove' ? 'Mangue' : 'Estuário', thirdId === 'river' ? 'waves' : thirdId === 'mangrove' ? 'trees' : 'route'],
    ['all', 'Todas', 'layout-grid'],
  ];

  const tabs = [['summary', 'Resumo'], ['conditions', 'Condições'], ['species', 'Espécies'], ['baits', 'Iscas'], ['strategy', 'Estratégia']];
  const topControls = `
    <div class="date-main"><button type="button" class="date-label" data-do="date">${marker('calendar-days')}<span>${escape(shortDateLabel(day))}</span></button></div>
    <div class="ai-mod-row">${modPills.map(([id, label, icon]) => `
      <button type="button" class="ai-mod-pill${id === profId ? ' active' : ''}" data-do="${id === 'all' ? 'profiles' : `profile:${id}`}">${marker(icon)}${label}</button>`).join('')}
    </div>
    <div class="sub-tabs" role="tablist">${tabs.map(([id, label]) => `
      <button type="button" class="sub-tab${aiSubTab === id ? ' active' : ''}" role="tab" aria-selected="${aiSubTab === id}" data-do="ai-tab:${id}">${label}</button>`).join('')}
    </div>`;

  const chatSection = `<section class="card ai-card">
    <div class="card-title"><div>${marker('bot')}<h2>Pergunte à Pesca IA</h2></div>${hasKey ? '<span class="ai-badge gemini">GEMINI + LOCAL</span>' : '<span class="ai-badge">OFFLINE OK</span>'}</div>
    <div class="chat-chips">${quickQuestions(ctx).map((q) => `<button type="button" class="chat-chip" data-do="ask-chip:${escape(q)}">${escape(q)}</button>`).join('')}</div>
    ${aiChatHistory.length ? `<div class="chat-log" id="chat-log">${aiChatHistory.map((m) => `<div class="chat-msg ${m.role}">${escape(m.text)}</div>`).join('')}</div>` : ''}
    <form id="ai-chat-form" class="chat-form">
      <input name="prompt" placeholder="Ex.: qual isca e linha usar agora?" maxlength="240" autocomplete="off" ${aiChatBusy ? 'disabled' : ''}>
      <button type="submit" class="primary" ${aiChatBusy ? 'disabled' : ''} aria-label="Enviar pergunta">${marker('send')}</button>
    </form>
  </section>`;

  let content = '';
  if (aiSubTab === 'summary') {
    content = `
      <section class="home-panel">
        <div class="panel-head"><span>${marker('activity')}Janela de Atividade dos Peixes</span><button type="button" class="panel-link" data-do="method" aria-label="Como avaliamos">${marker('info')}</button></div>
        ${activity24hChart(ctx.activity24h)}
      </section>
      <section class="home-panel">
        <div class="panel-head"><span>${marker('fish')}Principais Espécies (hoje)</span><button type="button" class="panel-link" data-do="ai-tab:species">Ver todas${marker('chevron-right')}</button></div>
        ${speciesGridMarkup(ctx.rankedSpecies.slice(0, 4), ctx.targetSpecies?.id, false)}
        ${ctx.targetSpecies ? `<p class="caption">Alvo selecionado: <strong>${escape(ctx.targetSpecies.name)}</strong> · toque novamente para limpar.</p>` : ''}
      </section>
      <section class="home-panel">
        <div class="panel-head"><span>${marker('target')}Iscas Recomendadas</span><button type="button" class="panel-link" data-do="ai-tab:baits">Montagens${marker('chevron-right')}</button></div>
        ${baitsGridMarkup(ctx.baits.slice(0, 3), false)}
      </section>
      <section class="home-panel ai-card">
        <div class="panel-head">
          <span>${marker('bot')}Análise Inteligente (IA) ${sourceBadge}</span>
          ${hasKey ? `<button type="button" class="panel-link" data-do="ai-gemini-refresh" ${aiRemoteAnalysis.loading ? 'disabled' : ''}>${aiRemoteAnalysis.loading ? 'Gerando…' : 'Atualizar IA'}</button>` : `<button type="button" class="panel-link" data-do="settings">Ativar Gemini</button>`}
        </div>
        <div class="ai-box"><span class="check-dot ok" aria-hidden="true">✓</span><p>${escape(analysisText)}</p></div>
        ${aiRemoteAnalysis.note ? `<p class="caption">${escape(aiRemoteAnalysis.note)}</p>` : ''}
      </section>
      ${chatSection}
      <button type="button" class="map-cta-btn" data-do="page:map">${marker('crosshair')}<span>Ver no mapa os melhores pontos</span>${marker('chevron-right')}</button>`;
  } else if (aiSubTab === 'conditions') {
    const items = insightsFor(forecast, ctx.row);
    content = `${riskCard([ctx.row])}<div class="insight-grid">${items.filter((i) => (ctx.profile.wave ? ['wind', 'rain', 'waves', 'tide', 'pressure', 'water'] : ['wind', 'rain', 'river', 'pressure', 'air']).includes(i.id)).map((it) => insightCard(it, true)).join('')}</div>${factorPanel(ctx.row)}`;
  } else if (aiSubTab === 'species') {
    content = `<section class="card">
      <div class="card-title"><div>${marker('fish')}<h2>Espécies para ${escape(ctx.profile.label)}</h2></div><span class="badge">${ctx.rankedSpecies.length} espécies</span></div>
      <p class="caption">Toque em uma espécie para personalizar as iscas, a análise e o chat.</p>
      ${speciesGridMarkup(ctx.rankedSpecies, ctx.targetSpecies?.id, true)}
    </section>`;
  } else if (aiSubTab === 'baits') {
    content = `<section class="card">
      <div class="card-title"><div>${marker('target')}<h2>Iscas e montagens</h2></div>${ctx.targetSpecies ? `<span class="badge">${escape(ctx.targetSpecies.name)}</span>` : ''}</div>
      ${baitsGridMarkup(ctx.baits, true)}
    </section>`;
  } else {
    const s = localAnalysis.strategy;
    content = `<section class="card">
      <div class="card-title"><div>${marker('shield-check')}<h2>Estratégia do dia</h2></div>${ctx.targetSpecies ? `<span class="badge">${escape(ctx.targetSpecies.name)}</span>` : ''}</div>
      <div class="strategy-list">
        <div class="strategy-row"><strong>${marker('layers')}Equipamento e montagem</strong><p>${escape(s.tackle)}</p></div>
        <div class="strategy-row"><strong>${marker('clock-4')}Janela e maré</strong><p>${escape(s.tideWindow)}</p></div>
        <div class="strategy-row"><strong>${marker('map-pin')}Onde arremessar</strong><p>${escape(s.castZones)}</p></div>
        <div class="strategy-row"><strong>${marker('wind')}Ajuste para o vento</strong><p>${escape(s.windAdjustment)}</p></div>
        <div class="strategy-row"><strong>${marker('shield-alert')}Segurança</strong><p>${escape(s.safety)}</p></div>
      </div>
    </section>${chatSection}`;
  }

  return `<div class="home-stack">${topControls}${content}</div>`;
}

function journalScreen() {
  const sorted = [...records].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return `<div class="section-head"><div><h1>Diário de pesca</h1><p class="section-intro">Salve capturas, iscas e pontos. Tudo fica guardado no aparelho.</p></div>${records.length ? actionText('new-catch', 'Registrar', 'plus', 'primary') : ''}</div>
    ${records.length ? `<div class="records">${sorted.map((record) => `
      <article class="card record">
        <span class="record-icon">${marker('fish')}</span>
        <div class="record-body">
          <h2>${escape(record.species)}${record.quantity > 1 ? ` · ${record.quantity}` : ''}</h2>
          <p class="caption">${escape(prettyDate(record.date, { day: '2-digit', month: 'short', year: 'numeric' }))}${record.time ? ` às ${escape(record.time)}` : ''} · ${escape(record.place)}${record.weight ? ` · ${format(record.weight, 2)} kg` : ''}</p>
          ${profiles[record.profile] ? `<span class="badge">${profiles[record.profile].label}</span>` : ''}
          ${record.notes ? `<p>${escape(record.notes)}</p>` : ''}
        </div>
        <div class="record-actions">${button(`edit:${record.id}`, 'Editar registro', 'pencil')}${button(`remove:${record.id}`, 'Excluir registro', 'trash-2')}</div>
      </article>`).join('')}</div>`
      : `<section class="card journal-empty">${marker('book-open')}<h2>Seu histórico começa aqui</h2><p class="caption">Registre capturas para visualizar seus pontos no mapa.</p>${actionText('new-catch', 'Registrar primeira captura', 'plus', 'secondary')}</section>`}`;
}

function alertsScreen() {
  if (!place) return bootLocationScreen();
  const forecast = guide();
  const summary = currentAlertsSummary(forecast);
  const bridgeStatus = getNativeBridgeStatus();
  return `<div class="home-stack">
    ${summary.hazards.length ? `<section class="risk-box"><header>${marker('triangle-alert')}<h2>Riscos previstos hoje</h2></header>${summary.hazards.map((h) => `<div class="risk-line"><strong>${escape(h.label)} · ${escape(h.first === h.last ? h.first : `${h.first}–${h.last}`)}</strong><p>${escape(h.text)}</p></div>`).join('')}${sourceLink(urls.alerts, 'Avisos oficiais da Marinha')}</section>` : `<section class="card"><div class="card-title"><div>${marker('shield-check')}<h2>Sem risco crítico previsto</h2></div><span class="badge good">OK</span></div><p class="caption">Mesmo sem alertas automáticos, confira as condições no local e os avisos da Marinha.</p></section>`}
    <section class="card">
      <div class="card-title"><div>${marker('clock-4')}<h2>Janelas do dia</h2></div></div>
      ${summary.windows.length ? `<div class="windows-pair">${summary.windows.map((w) => `<button type="button" class="win-card${w.kind === 'alt' ? ' alt' : ''}" data-do="page:ai">${marker(w.kind === 'alt' ? 'sunset' : 'sunrise')}<span><strong>${escape(w.label)}</strong><small>${w.score}% · ${escape(levels[w.state]?.short || '')}</small></span></button>`).join('')}</div>` : blank('Sem janela favorável restante para hoje.')}
    </section>
    ${summary.notices.map((n) => `<p class="data-note">${marker(n.icon)}<span><strong>${escape(n.title)}:</strong> ${escape(n.text)}</span></p>`).join('')}
    <section class="card">
      <div class="card-title"><div>${marker('bell-ring')}<h2>Notificações no Android</h2></div><span class="badge">${bridgeStatus.supported ? (bridgeStatus.permission === 'granted' ? 'Ativas' : 'Permissão') : 'Web'}</span></div>
      ${bridgeStatus.supported ? `
        <p class="caption">${summary.nextAlarm ? `Próximo aviso programado: ${escape(summary.nextAlarm.windowLabel)} (${escape(summary.nextAlarm.fireLabel)}).` : 'Ative para ser avisado antes da próxima boa janela de pesca.'}</p>
        <div class="form-actions">
          <button type="button" class="primary" data-do="toggle-notif">${marker('bell')}${settings.notifyEnabled ? 'Desativar avisos' : 'Ativar avisos'}</button>
          <button type="button" class="secondary" data-do="test-notif">${marker('send')}Testar</button>
        </div>`
        : `<p class="caption">As notificações locais nativas funcionam no app Android (APK). No navegador você continua vendo os alertas e o contador no sininho.</p>`}
      <div class="form-actions">${actionText('settings', 'Ajustar antecedência e nota mínima', 'sliders-horizontal', 'secondary')}</div>
    </section>
  </div>`;
}

function mapScreen() {
  const filters = [['all', 'Todos'], ['favorites', 'Favoritos'], ['spots', 'Pontos'], ['diary', 'Diário']];
  return `<div class="map-shell">
    <div class="map-toolbar">
      <div class="wide-buttons">${filters.map(([id, label]) => `<button type="button" class="pill${mapFilter === id ? ' active' : ''}" data-do="map-filter:${id}">${label}</button>`).join('')}</div>
      <div class="date-controls">
        <button type="button" class="secondary" data-do="map-theme">${marker(mapDarkTiles ? 'sun' : 'moon')}${mapDarkTiles ? 'Claro' : 'Escuro'}</button>
        <button type="button" class="secondary" data-do="map-recenter" aria-label="Centralizar no GPS">${marker('locate-fixed')}</button>
      </div>
    </div>
    <div id="map-canvas" aria-label="Mapa interativo de pontos de pesca"></div>
    <div id="map-offline" hidden></div>
    <div id="map-sheet" class="map-sheet"></div>
  </div>`;
}

function moreScreen() {
  const bridge = getNativeBridgeStatus();
  return `<div class="section-head"><div><h1>Mais opções</h1><p class="section-intro">Pontos salvos, favoritos, alertas e configurações do app.</p></div></div>
    <div class="more-menu">
      <button type="button" class="menu-item" data-do="places"><span class="menu-item-icon">${marker('map-pin')}</span><span><strong>Pontos e localização</strong><small>${escape(place?.name || 'Escolher cidade ou GPS')} · ${favorites.length} favorito(s)</small></span>${marker('chevron-right')}</button>
      <button type="button" class="menu-item" data-do="page:map"><span class="menu-item-icon">${marker('map')}</span><span><strong>Mapa de melhores pontos</strong><small>Ver seus locais, favoritos, Diário e rotas</small></span>${marker('chevron-right')}</button>
      <button type="button" class="menu-item" data-do="page:alerts"><span class="menu-item-icon">${marker('bell-ring')}</span><span><strong>Alertas e notificações</strong><small>${bridge.supported ? (settings.notifyEnabled ? 'Notificações ativadas' : 'Toque para configurar') : 'Painel de riscos e janelas'}</small></span>${marker('chevron-right')}</button>
      <button type="button" class="menu-item" data-do="settings"><span class="menu-item-icon">${marker('key-round')}</span><span><strong>Configurações e Pesca IA (Gemini)</strong><small>${settings.geminiKey ? 'Chave Gemini configurada localmente' : 'Motor local gratuito ativo'}</small></span>${marker('chevron-right')}</button>
      <button type="button" class="menu-item" data-do="method"><span class="menu-item-icon">${marker('info')}</span><span><strong>Como avaliamos</strong><small>Pesos das 7 modalidades e critérios de risco</small></span>${marker('chevron-right')}</button>
      <button type="button" class="menu-item" data-do="about"><span class="menu-item-icon">${marker('shield-check')}</span><span><strong>Fontes, privacidade e sobre</strong><small>Open-Meteo, CHM, BigDataCloud, OSM e licenças</small></span>${marker('chevron-right')}</button>
    </div>`;
}

function hydrateMapIfNeeded() {
  if (page !== 'map') {
    destroyMap();
    mapInstance = null;
    return;
  }
  const screen = $('#screen');
  const points = collectMapPoints({ gpsPlace, activePlace: place, spots, custom, favorites, catches: records });
  const center = (gpsPlace && Number.isFinite(gpsPlace.lat)) ? gpsPlace : (place || points[0] || { lat: -16.278, lon: -39.025 });
  mapInstance = mountMap(screen, {
    points,
    center,
    filter: mapFilter,
    darkTiles: mapDarkTiles,
    online: navigator.onLine,
    selectedPoint: mapSelectedPoint,
  }, {
    onSelectPoint(pt) { mapSelectedPoint = pt; },
    onViewForecast(pt) {
      if (pt.kind === 'gps' && gpsPlace) {
        selectedId = 'gps';
        write('selected', 'gps');
        place = gpsPlace;
        page = 'home';
        refresh();
        return;
      }
      if (pt.place && allPlaces().some((p) => p.id === pt.place.id)) {
        selectPlace(pt.place);
        return;
      }
      addPlace(pt.name, pt.region || 'Ponto do mapa', pt.lat, pt.lon, null);
    },
    onToggleFavorite(pt) {
      if (pt.kind === 'gps') { toggleFavorite(); return; }
      const existing = allPlaces().find((p) => p.id === pt.id);
      if (existing) {
        const has = favorites.includes(existing.id);
        favorites = has ? favorites.filter((id) => id !== existing.id) : [...favorites, existing.id];
        write('favorites', favorites);
        toast(has ? 'Removido dos favoritos.' : 'Salvo nos favoritos.');
      } else {
        const created = { id: `custom-${pt.lat.toFixed(4)}_${pt.lon.toFixed(4)}-${Date.now()}`, name: pt.name, region: pt.region || 'Do mapa', lat: pt.lat, lon: pt.lon, zone: null };
        custom.push(created);
        favorites = [...favorites, created.id];
        write('places', custom);
        write('favorites', favorites);
        toast('Ponto salvo nos favoritos.');
      }
      render();
    },
  });
}

let lastRenderedPage = '';

function render() {
  if (page !== 'map' && mapInstance) {
    destroyMap();
    mapInstance = null;
  }
  const focus = document.activeElement?.dataset?.do;
  $('#header').innerHTML = headerMarkup();
  syncNavBar();

  const viewMap = {
    home: homeScreen,
    forecast: forecastScreen,
    ai: aiScreen,
    journal: journalScreen,
    more: moreScreen,
    map: mapScreen,
    alerts: alertsScreen,
  };
  const body = (viewMap[page] || homeScreen)();
  const screenEl = $('#screen');
  const pageChanged = lastRenderedPage && lastRenderedPage !== page;
  const prevIdx = NAV_PAGES.findIndex(([id]) => id === (lastRenderedPage === 'map' ? 'more' : lastRenderedPage));
  const nextIdx = NAV_PAGES.findIndex(([id]) => id === (page === 'map' ? 'more' : page));
  lastRenderedPage = page;
  screenEl.innerHTML = `${body}<footer class="sources"><span>${page === 'journal' ? 'Dados salvos no aparelho' : 'Maré de Linha · Horário local'}</span>${actionText('about', 'Fontes e sobre', 'info')}</footer>`;
  if (pageChanged) {
    screenEl.classList.remove('screen-enter-left', 'screen-enter-right', 'screen-enter-fade');
    void screenEl.offsetWidth;
    if (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
      screenEl.classList.add(nextIdx > prevIdx ? 'screen-enter-right' : 'screen-enter-left');
    } else {
      screenEl.classList.add('screen-enter-fade');
    }
  }
  hydrateMapIfNeeded();
  if (focus && !$('#dialog').open) document.querySelector(`[data-do="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function openDialog(title, body) {
  const box = $('#dialog');
  box.setAttribute('closedby', 'any');
  box.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2>${button('close', 'Fechar', 'x')}</div>${body}`;
  if (!box.open) box.showModal();
}

function placeItems(list) {
  return list.length ? list.map((p) => `
    <button class="place" type="button" data-do="select:${escape(p.id)}">
      ${marker(favorites.includes(p.id) ? 'star' : 'map-pin')}
      <span><strong>${escape(p.name)}</strong><small>${escape(p.region || '')}</small></span>
      <span class="end">${marker(p.id === place?.id && selectedId !== 'gps' ? 'check' : 'chevron-right')}</span>
    </button>`).join('') : blank('Nenhum ponto encontrado. Busque uma cidade ou informe as coordenadas.');
}

function showPlaces(errorBanner = '') {
  const ordered = [...allPlaces()].sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)));
  const hasGpsCity = Boolean(gpsPlace?.name && gpsPlace.name !== 'Minha localização');
  const gpsTitle = hasGpsCity ? gpsPlace.name : 'Minha localização (GPS)';
  const gpsSub = hasGpsCity
    ? 'GPS automático · Atualiza ao abrir'
    : 'Detectar sua localização automaticamente';
  openDialog('Escolher ponto de pesca', `
    <button type="button" class="place pinned-gps" data-do="use-gps">
      ${marker('locate-fixed')}
      <span><strong>${escape(gpsTitle)}</strong><small>${escape(gpsSub)}</small></span>
      <span class="end">${marker(selectedId === 'gps' && !errorBanner ? 'check' : 'chevron-right')}</span>
    </button>
    ${errorBanner ? `<p class="form-error" role="status">${escape(errorBanner)}</p>` : ''}
    <form id="search" class="field">
      <input id="query" name="query" aria-label="Buscar cidade" placeholder="Ex.: Santa Cruz Cabrália ou Santos" type="search" maxlength="65" autocomplete="off">
      <div class="form-actions">
        <button class="secondary" type="submit">${marker('search')}Buscar cidade</button>
        ${actionText('coords', 'Coordenadas', 'map-pin', 'secondary')}
      </div>
    </form>
    <p class="form-error" id="search-status" role="status"></p>
    <div id="place-list" class="places">${placeItems(ordered)}</div>
    <div id="search-results" class="places" hidden></div>
  `);
  $('#query')?.addEventListener('input', ({ target }) => {
    const query = normalize(target.value.trim());
    $('#place-list').innerHTML = placeItems(ordered.filter((p) => normalize(`${p.name} ${p.region}`).includes(query)));
    $('#search-results').hidden = true;
  });
}

function coordsDialog() {
  openDialog('Adicionar coordenadas', `<form id="coords">
    <label class="field">Nome do ponto<input name="name" maxlength="56" placeholder="Meu pesqueiro" required></label>
    <div class="form-pair">
      <label class="field">Latitude<input name="lat" inputmode="decimal" placeholder="-16,278" required></label>
      <label class="field">Longitude<input name="lon" inputmode="decimal" placeholder="-39,025" required></label>
    </div>
    <p class="form-error" role="status"></p>
    <div class="form-actions"><button type="submit" class="primary">Salvar ponto</button>${actionText('places', 'Voltar', 'chevron-left', 'secondary')}</div>
  </form>`);
}

function settingsDialog() {
  const bridge = getNativeBridgeStatus();
  openDialog('Configurações', `<form id="settings-form">
    <div class="field">
      <label for="gemini-key">Chave API do Gemini (opcional)</label>
      <input id="gemini-key" name="geminiKey" type="password" value="${escape(settings.geminiKey || '')}" placeholder="Deixe vazio para usar só a IA local gratuita" autocomplete="off">
      <small class="caption">Salva apenas neste aparelho. Sem chave, toda a análise e chat seguem funcionando offline.</small>
    </div>
    <label class="field">Modelo Gemini
      <select name="geminiModel">${GEMINI_MODELS.map(([id, label]) => `<option value="${id}" ${settings.geminiModel === id ? 'selected' : ''}>${escape(label)}</option>`).join('')}</select>
    </label>
    <div class="toggle-row">
      <label for="notify-enabled"><strong>Alertas de janela de pesca</strong><br><small class="caption">${bridge.supported ? `Android API ${bridge.sdk} · ${bridge.permission === 'granted' ? 'permissão concedida' : 'pedirá permissão'}` : 'Ativo no APK Android'}</small></label>
      <input id="notify-enabled" name="notifyEnabled" type="checkbox" ${settings.notifyEnabled ? 'checked' : ''}>
    </div>
    <div class="form-pair">
      <label class="field">Antecedência (min)
        <select name="notifyLeadMin">${[30, 60, 120].map((m) => `<option value="${m}" ${Number(settings.notifyLeadMin) === m ? 'selected' : ''}>${m} min antes</option>`).join('')}</select>
      </label>
      <label class="field">Nota mínima (%)
        <select name="notifyMinScore">${[60, 74, 88].map((s) => `<option value="${s}" ${Number(settings.notifyMinScore) === s ? 'selected' : ''}>${s}% ou mais</option>`).join('')}</select>
      </label>
    </div>
    <div class="form-actions">
      <button type="submit" class="primary">Salvar configurações</button>
      ${settings.geminiKey ? `<button type="button" class="secondary" data-do="clear-gemini">Limpar chave</button>` : ''}
    </div>
  </form>`);
}

function addPlace(name, region, lat, lon, area) {
  const id = `custom-${lat.toFixed(4)}_${lon.toFixed(4)}-${Date.now()}`;
  const chosen = { id, name, region, lat, lon, zone: area || null };
  custom.push(chosen);
  write('places', custom);
  selectPlace(chosen);
}

function selectPlace(next) {
  if (!next) return;
  if ($('#dialog').open) $('#dialog').close();
  selectedId = next.id;
  write('selected', selectedId);
  place = next;
  manualOverridePlaces.delete(next.id);
  autoProfile = null;
  page = 'home';
  tideMode = 'auto';
  tideView = 'day';
  weatherMetric = '';
  day = today();
  pickedHour = null;
  window.scrollTo(0, 0);
  refresh();
}

async function geocode(form) {
  const query = String(new FormData(form).get('query') || '').trim();
  const info = $('#search-status');
  if (!info) return;
  if (query.length < 3) { info.textContent = 'Digite pelo menos 3 caracteres.'; return; }
  info.textContent = 'Buscando cidades…';
  const field = $('#query');
  try {
    const options = new URLSearchParams({ name: query, count: '12', language: 'pt', countryCode: 'BR' });
    const cities = (await requestJson(`https://geocoding-api.open-meteo.com/v1/search?${options}`)).results || [];
    if (!info.isConnected || field.value.trim() !== query) return;
    info.textContent = cities.length ? '' : 'Nenhuma cidade encontrada.';
    const panel = $('#search-results');
    panel.hidden = !cities.length;
    panel.innerHTML = cities.map(({ name, admin1 }) => `<button type="button" class="place">${marker('map-pin')}<span><strong>${escape(name)}</strong><small>${escape(admin1 || 'Brasil')}</small></span></button>`).join('');
    [...panel.children].forEach((element, i) => {
      const city = cities[i];
      element.addEventListener('click', () => addPlace(city.name, city.admin1 || 'Brasil', city.latitude, city.longitude, city.timezone));
    });
  } catch {
    if (info.isConnected && field.value.trim() === query) info.textContent = 'Busca indisponível. Tente novamente ou informe coordenadas.';
  }
}

function catchForm(record) {
  const entry = record || { date: day, place: place?.name || '', quantity: 1, profile: effectiveProfileId(), time: day === today() ? clock().slice(11) : '' };
  openDialog(record ? 'Editar registro' : 'Registrar captura', `<form id="catch" data-id="${escape(entry.id || '')}">
    <label class="field">Espécie<input name="species" value="${escape(entry.species || '')}" maxlength="60" placeholder="Ex.: Robalo" required></label>
    <div class="form-pair"><label class="field">Data<input name="date" type="date" min="1900-01-01" max="2100-12-31" value="${escape(entry.date)}" required></label><label class="field">Local<input name="place" maxlength="70" value="${escape(entry.place)}" required></label></div>
    <div class="form-pair"><label class="field">Horário<input name="time" type="time" value="${escape(entry.time || '')}"></label><label class="field">Modalidade<select name="profile"><option value="">Sem modalidade</option>${Object.entries(profiles).map(([id, p]) => `<option value="${id}" ${id === entry.profile ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label></div>
    <div class="form-pair"><label class="field">Quantidade<input name="quantity" type="number" min="1" max="999" step="1" value="${entry.quantity}" required></label><label class="field">Peso total (kg)<input name="weight" inputmode="decimal" placeholder="Opcional" value="${entry.weight ? String(entry.weight).replace('.', ',') : ''}"></label></div>
    <label class="field">Anotações<textarea name="notes" maxlength="500" rows="3" placeholder="Isca, técnica ou condições">${escape(entry.notes || '')}</textarea></label>
    <p class="form-error" role="status"></p>
    <div class="form-actions"><button type="submit" class="primary">Salvar registro</button></div>
  </form>`);
}

function aboutDialog() {
  const stationLinks = spots.filter(({ id }) => officialStations[id]).map(({ id, name }) => sourceLink(chmSource(id), name)).join(', ');
  openDialog('Fontes e privacidade', `<div class="info-list">
    <div><strong>Maré de Linha · 3.0</strong><p>App gratuito de pesca em português, sem anúncios ou assinatura. Favoritos, capturas e chave Gemini opcional ficam salvos somente no aparelho.</p></div>
    <div><strong>Localização e nome da cidade</strong><p>As coordenadas do GPS podem ser enviadas ao ${sourceLink(urls.bigdatacloud, 'BigDataCloud')} para identificar automaticamente sua cidade/bairro (com fallback offline "Minha localização").</p></div>
    <div><strong>Tempo, mar e rio</strong><p>${sourceLink(urls.forecast, 'Open-Meteo Forecast')}, ${sourceLink(urls.marine, 'Marine API')} e ${sourceLink(urls.river, 'GloFAS')}. Marés oficiais 2026 incluídas: ${stationLinks}.</p></div>
    <div><strong>Mapa e IA</strong><p>Mapa via Leaflet + blocos © OpenStreetMap. A Pesca IA funciona 100% offline/local; se você informar uma chave Gemini nas Configurações, o contexto da previsão é enviado diretamente para a API Gemini.</p></div>
    <div><strong>Notificações</strong><p>No Android, os avisos antes da melhor janela são agendados localmente no aparelho via AlarmManager.</p></div>
    <div class="form-actions">${actionText('method', 'Como avaliamos', 'info', 'secondary')}${actionText('licenses', 'Licenças', 'book-open', 'secondary')}</div>
  </div>`);
}

async function licensesDialog() {
  openDialog('Licenças de componentes', '<div id="license-text" class="fineprint">Carregando…</div>');
  const content = $('#license-text');
  try {
    const result = await fetch('static/licencas.txt');
    if (!result.ok) throw Error('indisponível');
    content.textContent = await result.text();
  } catch {
    content.textContent = 'Consulte as licenças no código-fonte do aplicativo.';
  }
}

function toggleFavorite() {
  if (!place) return;
  if (place.id === 'gps' && gpsPlace) {
    const result = snapshotGpsFavorite(gpsPlace, allPlaces(), favorites, Date.now());
    if (!result) return;
    if (result.createdCustom) {
      custom.push(result.createdCustom);
      write('places', custom);
    }
    favorites = result.favorites;
    write('favorites', favorites);
    render();
    toast(result.action === 'added' ? `${result.spot.name} salvo nos favoritos.` : `${result.spot.name} removido dos favoritos.`);
    return;
  }
  const exists = favorites.includes(place.id);
  favorites = exists ? favorites.filter((id) => id !== place.id) : [...favorites, place.id];
  write('favorites', favorites);
  render();
  toast(exists ? 'Ponto removido dos favoritos.' : 'Ponto salvo nos favoritos.');
}

async function runGeminiAnalysisRefresh() {
  if (!place || !settings.geminiKey?.trim()) return;
  const forecast = guide();
  const ctx = getAiContext(forecast);
  const key = [place.id, day, ctx.profileId, ctx.targetSpecies?.id || '', settings.geminiModel].join('|');
  aiRemoteAnalysis = { key, text: '', source: 'local', loading: true, note: '' };
  render();
  const res = await generateGeminiResponse({
    apiKey: settings.geminiKey,
    model: settings.geminiModel,
    mode: 'analysis',
    ctx,
  });
  aiRemoteAnalysis = {
    key,
    text: res.text,
    source: res.source,
    loading: false,
    note: res.source === 'gemini' ? `Gerado com ${settings.geminiModel}.` : 'Sem resposta da nuvem — exibindo análise local.',
  };
  render();
}

async function handleChatPrompt(question) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ || !place || aiChatBusy) return;
  aiChatHistory = [...aiChatHistory, { role: 'user', text: cleanQ }];
  aiChatBusy = true;
  render();
  const ctx = getAiContext(guide());
  let reply;
  if (settings.geminiKey?.trim()) {
    reply = await generateGeminiResponse({
      apiKey: settings.geminiKey,
      model: settings.geminiModel,
      mode: 'chat',
      prompt: cleanQ,
      ctx,
      history: aiChatHistory.slice(0, -1),
    });
  } else {
    reply = answerLocalQuestion(cleanQ, ctx);
  }
  aiChatHistory = [...aiChatHistory, { role: 'bot', text: reply.text }];
  aiChatBusy = false;
  render();
  const log = $('#chat-log');
  if (log) log.scrollTop = log.scrollHeight;
}

const setDay = (date) => {
  if (date >= '1900-01-01' && date <= '2100-12-31') { day = date; pickedHour = null; }
  render();
};

function go(target) {
  if (target !== 'map' && mapInstance) { destroyMap(); mapInstance = null; }
  page = target;
  window.scrollTo(0, 0);
  render();
  $('#screen')?.focus({ preventScroll: true });
}

const actions = {
  page: go,
  'forecast-tab': (tab) => { forecastTab = tab; page === 'forecast' ? render() : go('forecast'); },
  'ai-tab': (tab) => { aiSubTab = tab; render(); },
  'tide-mode': (val) => { tideMode = val; render(); },
  'tide-view': (val) => { tideView = val; render(); },
  'moon-view': (val) => { moonView = val; render(); },
  'weather-metric': (val) => { weatherMetric = val; render(); },
  'map-filter': (val) => { mapFilter = val; render(); },
  'map-theme': () => { mapDarkTiles = !mapDarkTiles; render(); },
  'map-recenter': () => { if (gpsPlace) { mapSelectedPoint = null; mapInstance?.update?.({ center: gpsPlace }); } else locateAuto({ openPickerOnFail: true }); },
  prev: () => setDay(plusDay(day, -1)),
  next: () => setDay(plusDay(day, 1)),
  refresh: () => { if (!loading) { if (selectedId === 'gps') locateAuto({ forceRefresh: true }); else refresh(); } },
  'retry-gps': () => locateAuto({ openPickerOnFail: true, forceRefresh: true }),
  'use-gps': () => {
    if ($('#dialog').open) $('#dialog').close();
    selectedId = 'gps';
    write('selected', 'gps');
    place = gpsPlace || null;
    autoProfile = null;
    page = 'home';
    render();
    locateAuto({ openPickerOnFail: true, forceRefresh: !gpsPlace });
  },
  profiles: () => openDialog('Como você vai pescar?', profileOptions(effectiveProfileId())),
  profile: (value) => {
    if (!Object.hasOwn(profiles, value)) return;
    const prevEffective = effectiveProfileId();
    const changedSource = (prevEffective === 'river') !== (value === 'river');
    userProfileId = value;
    autoProfile = null;
    if (place) manualOverridePlaces.add(place.id);
    write('profile', value);
    if ($('#dialog').open) $('#dialog').close();
    if (changedSource && place) refresh(); else render();
  },
  'target-species': (id) => {
    targetSpeciesId = targetSpeciesId === id ? null : id;
    write('target-species', targetSpeciesId);
    render();
  },
  'ai-gemini-refresh': runGeminiAnalysisRefresh,
  'ask-chip': (q) => handleChatPrompt(q),
  'plan-day': (d) => { day = d; pickedHour = null; forecastTab = 'week'; go('forecast'); },
  method: () => {
    const f = guide();
    if (f) openDialog('Como avaliamos', methodology(f, referenceRow(f)));
  },
  hour: (stamp) => {
    const f = guide();
    const r = f?.rows?.get(stamp);
    if (r) openDialog(`${dateName(stamp.slice(0, 10), today())} · ${stamp.slice(11)}`, hourDetail(r));
  },
  'conditions-hour': (stamp) => {
    day = stamp.slice(0, 10);
    pickedHour = stamp.slice(11, 13);
    $('#dialog').close();
    forecastTab = 'weather';
    go('forecast');
  },
  date: () => showCalendarDialog(),
  'cal-month': (m) => showCalendarDialog(m),
  'cal-pick': (d) => { $('#dialog').close(); setDay(d); },
  'hour-now': () => { pickedHour = ''; render(); },
  'date-today': () => { $('#dialog').close(); setDay(today()); },
  'choose-hour': () => {
    const f = guide();
    if (!f) return;
    openDialog('Horário da previsão', `<div class="wide-buttons">${f.hours(day).map((r) => actionText(`pick-hour:${r.time.slice(11, 13)}`, r.time.slice(11), '', 'secondary')).join('')}</div>`);
  },
  'pick-hour': (h) => { pickedHour = h; $('#dialog').close(); render(); },
  places: () => showPlaces(),
  coords: coordsDialog,
  settings: settingsDialog,
  'clear-gemini': () => {
    settings = { ...settings, geminiKey: '' };
    write('settings', settings);
    aiRemoteAnalysis = { key: '', text: '', source: 'local', loading: false, note: '' };
    $('#dialog').close();
    render();
    toast('Chave Gemini removida. IA local ativa.');
  },
  'toggle-notif': () => {
    const status = getNativeBridgeStatus();
    if (!status.supported) { toast('Notificações nativas disponíveis no app Android.'); return; }
    if (!settings.notifyEnabled && status.permission !== 'granted') {
      requestNativeNotificationPermission();
      settings = { ...settings, notifyEnabled: true };
      write('settings', settings);
      toast('Solicitando permissão de notificações…');
      render();
      return;
    }
    settings = { ...settings, notifyEnabled: !settings.notifyEnabled };
    write('settings', settings);
    const res = syncNativeNotifications(currentAlertsSummary(guide()), settings);
    render();
    toast(settings.notifyEnabled ? (res.scheduled ? `Aviso agendado (${res.fireLabel}).` : 'Alertas ativados.') : 'Alertas desativados.');
  },
  'test-notif': () => {
    const ok = sendTestNativeNotification(place);
    toast(ok ? 'Notificação de teste enviada.' : 'Conceda permissão de notificações primeiro.');
  },
  select: (id) => selectPlace(allPlaces().find((p) => p.id === id)),
  favorite: toggleFavorite,
  about: aboutDialog,
  licenses: licensesDialog,
  close: () => $('#dialog').close(),
  'new-catch': () => catchForm(),
  edit: (id) => catchForm(records.find((r) => r.id === id)),
  remove: (id) => openDialog('Excluir registro?', `<p class="caption">O registro será removido deste aparelho.</p><div class="form-actions">${actionText('close', 'Cancelar', '', 'secondary')}${actionText(`confirm-remove:${id}`, 'Excluir', 'trash-2', 'primary danger')}</div>`),
  'confirm-remove': (id) => {
    records = records.filter((item) => item.id !== id);
    write('catches', records);
    $('#dialog').close();
    render();
    toast('Registro excluído.');
  },
};

document.addEventListener('click', (event) => {
  const control = event.target.closest('[data-do]');
  if (!control) return;
  const [name, ...rest] = control.dataset.do.split(':');
  actions[name]?.(rest.join(':'));
});

const parseDecimal = (raw) => (String(raw || '').trim() ? Number(String(raw).trim().replace(',', '.')) : NaN);
document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  if (form.id === 'search') { geocode(form); return; }
  if (form.id === 'date') { $('#dialog').close(); setDay(data.day); return; }
  if (form.id === 'ai-chat-form') {
    const text = String(data.prompt || '').trim();
    if (text) { form.reset(); handleChatPrompt(text); }
    return;
  }
  if (form.id === 'coords') {
    const lat = parseDecimal(data.lat);
    const lon = parseDecimal(data.lon);
    if (!data.name?.trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      $('.form-error').textContent = 'Informe um nome, latitude de −90 a 90 e longitude de −180 a 180.';
      return;
    }
    addPlace(data.name.trim(), 'Ponto por coordenadas', lat, lon, null);
    return;
  }
  if (form.id === 'settings-form') {
    const notifyEnabled = Boolean(form.querySelector('[name="notifyEnabled"]')?.checked);
    settings = {
      geminiKey: String(data.geminiKey || '').trim(),
      geminiModel: String(data.geminiModel || DEFAULT_GEMINI_MODEL),
      notifyEnabled,
      notifyLeadMin: Number(data.notifyLeadMin) || 60,
      notifyMinScore: Number(data.notifyMinScore) || 60,
    };
    write('settings', settings);
    aiRemoteAnalysis = { key: '', text: '', source: 'local', loading: false, note: '' };
    $('#dialog').close();
    if (notifyEnabled && getNativeBridgeStatus().supported && getNativeBridgeStatus().permission !== 'granted') {
      requestNativeNotificationPermission();
    } else {
      maybeSyncNotifications(guide());
    }
    render();
    toast('Configurações salvas.');
    return;
  }
  if (form.id === 'catch') {
    const weight = data.weight?.trim() ? parseDecimal(data.weight) : 0;
    if (!data.species?.trim() || !data.place?.trim() || !Number.isFinite(weight) || weight < 0 || weight > 99999) {
      $('.form-error').textContent = 'Preencha espécie e local e informe um peso válido.';
      return;
    }
    const id = form.dataset.id || globalThis.crypto.randomUUID();
    const record = {
      id,
      species: data.species.trim(),
      date: data.date,
      place: data.place.trim(),
      quantity: Number(data.quantity) || 1,
      weight,
      notes: String(data.notes || '').trim(),
      time: data.time || '',
      profile: data.profile || '',
      ...(place && Number.isFinite(place.lat) && Number.isFinite(place.lon) ? { lat: place.lat, lon: place.lon, placeId: place.id } : {}),
    };
    records = [...records.filter((item) => item.id !== id), record];
    write('catches', records);
    $('#dialog').close();
    render();
    toast('Registro salvo.');
  }
});

// Light-dismiss fallback for <dialog closedby="any"> where unsupported
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const dlg = $('#dialog');
  if (dlg) {
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dlg.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dlg.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) dlg.close(); });
  }
}

window.addEventListener('online', () => {
  if (page === 'map') render();
  if (!loading && place) refresh();
});
window.addEventListener('offline', () => { if (page === 'map') render(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || loading) return;
  if (selectedId === 'gps' && Date.now() - lastGpsCheckAt > 15 * 60 * 1000) {
    locateAuto({ openPickerOnFail: false });
    return;
  }
  const observed = place ? (cached[place.id]?.weather?.stamp || 0) : 0;
  if (place && Date.now() - observed > 30 * 60 * 1000) refresh();
  else render();
});

window.addEventListener('mare-back', (event) => {
  if ($('#dialog').open) $('#dialog').close();
  else if (page !== 'home') go('home');
  else return;
  event.preventDefault();
});

window.addEventListener('mare-open-alerts', () => { go('alerts'); });
window.addEventListener('mare-notif-permission', (ev) => {
  if (ev?.detail?.status === 'granted' && settings.notifyEnabled) {
    const res = syncNativeNotifications(currentAlertsSummary(guide()), settings);
    toast(res.scheduled ? `Notificações ativadas (${res.fireLabel}).` : 'Permissão de notificações concedida.');
  }
  render();
});

function updateHourLive() {
  const forecast = guide();
  if (!forecast) return;
  const row = referenceRow(forecast);
  const pDelta = currentPressureDelta();
  const heroSlot = document.querySelector('[data-live-hero]');
  if (heroSlot) heroSlot.innerHTML = potentialHeroCard(row, forecast, localCaption(), loading, pDelta);
  const homeSlot = document.querySelector('[data-live-home]');
  if (homeSlot) {
    const hazards = forecast.selectedPlan?.hazardTimes || [];
    homeSlot.innerHTML = `${autoProfile === 'river' ? `<p class="data-note">${marker('waves')}<span>Ponto longe do mar — modo Rio ativado automaticamente. <button type="button" class="text-button" data-do="profiles">Alterar</button></span></p>` : ''}
      ${hazards.length ? riskCard(hazards) : ''}
      ${homeWindowsPanel(forecast.selectedPlan)}
      ${modalityTilesPanel(effectiveProfileId())}
      ${homeTidePanel(forecast, row)}
      ${liveMetricsStrip(row, forecast, pDelta)}`;
  }
  const insightsSlot = document.querySelector('[data-live-insights]');
  if (insightsSlot) {
    const isRiver = !forecast.profile.wave;
    const allInsights = insightsFor(forecast, row);
    const chosen = allInsights.filter(({ id }) => (isRiver ? ['wind', 'rain', 'river', 'pressure', 'air'] : ['wind', 'rain', 'waves', 'current', 'pressure', 'water']).includes(id));
    insightsSlot.innerHTML = `${riskCard([row])}<div class="insight-grid">${chosen.map((item) => insightCard(item)).join('')}</div>`;
  }
}

document.addEventListener('input', (event) => {
  const slider = event.target.closest('[data-hour-slider]');
  if (!slider) return;
  const h = String(slider.value).padStart(2, '0');
  if (pickedHour === h) return;
  pickedHour = h;
  const label = slider.closest('.hour-slider-card')?.querySelector('.hour-slider-label strong');
  if (label) label.textContent = `${h}h`;
  updateHourLive();
});

document.addEventListener('change', (event) => {
  const slider = event.target.closest('[data-hour-slider]');
  if (!slider) return;
  pickedHour = String(slider.value).padStart(2, '0');
  render();
});

// Boot lifecycle — NEVER default to Salvador
if (globalThis.MareAndroid?.consumeLaunchAction) {
  try {
    if (globalThis.MareAndroid.consumeLaunchAction() === 'alerts') page = 'alerts';
  } catch { /* ignore */ }
}
render();

if (selectedId === 'gps') {
  if (place) {
    const observed = cached[place.id]?.weather?.stamp || 0;
    if (Date.now() - observed > 30 * 60 * 1000) refresh();
    locateAuto({ openPickerOnFail: false });
  } else {
    locateAuto({ openPickerOnFail: true });
  }
} else if (place) {
  refresh();
} else {
  selectedId = 'gps';
  write('selected', 'gps');
  locateAuto({ openPickerOnFail: true });
}
