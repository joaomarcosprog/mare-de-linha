import L from 'leaflet';
import { distanceKm, format } from './data.js';
import { escape, marker } from './ui.js';

let activeMap = null;
let activeTileLayer = null;
let activeMarkerLayer = null;

const norm = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function googleMapsRouteUrl(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'https://www.google.com/maps';
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(5)},${lon.toFixed(5)}`;
}

export function collectMapPoints({
  gpsPlace = null,
  activePlace = null,
  spots = [],
  custom = [],
  favorites = [],
  catches = [],
} = {}) {
  const origin = (gpsPlace && Number.isFinite(gpsPlace.lat) && Number.isFinite(gpsPlace.lon))
    ? gpsPlace
    : (activePlace && Number.isFinite(activePlace.lat) && Number.isFinite(activePlace.lon) ? activePlace : null);

  const favSet = new Set(Array.isArray(favorites) ? favorites : []);
  const allPlaces = [...(Array.isArray(spots) ? spots : []), ...(Array.isArray(custom) ? custom : [])];
  const byId = new Map(allPlaces.map((p) => [p.id, p]));
  const byName = new Map(allPlaces.map((p) => [norm(p.name), p]));

  const points = [];
  const addPoint = (entry) => {
    if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon)) return;
    const dist = origin ? distanceKm(origin.lat, origin.lon, entry.lat, entry.lon) : null;
    points.push({ ...entry, distanceKm: Number.isFinite(dist) ? dist : null });
  };

  if (gpsPlace && Number.isFinite(gpsPlace.lat) && Number.isFinite(gpsPlace.lon)) {
    addPoint({
      id: 'gps',
      kind: 'gps',
      name: gpsPlace.name || 'Minha localização',
      region: gpsPlace.region || 'Ponto por GPS',
      lat: gpsPlace.lat,
      lon: gpsPlace.lon,
      isFavorite: false,
      place: gpsPlace,
      catchCount: 0,
    });
  }

  const catchCountBySpot = new Map();
  const diaryCustom = [];
  for (const record of Array.isArray(catches) ? catches : []) {
    if (!record) continue;
    if (record.placeId && byId.has(record.placeId)) {
      catchCountBySpot.set(record.placeId, (catchCountBySpot.get(record.placeId) || 0) + 1);
      continue;
    }
    if (Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
      const key = `${record.lat.toFixed(3)}_${record.lon.toFixed(3)}`;
      const existing = diaryCustom.find((item) => item.key === key);
      if (existing) existing.catchCount += 1;
      else diaryCustom.push({
        key,
        id: `diary-${key}`,
        kind: 'diary',
        name: record.place || 'Registro do Diário',
        region: `${record.species || 'Captura'} · Diário`,
        lat: record.lat,
        lon: record.lon,
        isFavorite: false,
        catchCount: 1,
        place: { id: `custom-${record.lat.toFixed(4)}_${record.lon.toFixed(4)}`, name: record.place || 'Ponto do Diário', region: 'Do Diário', lat: record.lat, lon: record.lon, zone: null },
      });
      continue;
    }
    const matched = byName.get(norm(record.place));
    if (matched) {
      catchCountBySpot.set(matched.id, (catchCountBySpot.get(matched.id) || 0) + 1);
    }
  }

  for (const p of allPlaces) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const isFav = favSet.has(p.id);
    const catchCount = catchCountBySpot.get(p.id) || 0;
    addPoint({
      id: p.id,
      kind: isFav ? 'favorite' : (catchCount > 0 ? 'diary' : 'spot'),
      name: p.name,
      region: p.region || 'Brasil',
      lat: p.lat,
      lon: p.lon,
      isFavorite: isFav,
      place: p,
      catchCount,
    });
  }

  for (const entry of diaryCustom) {
    addPoint(entry);
  }

  points.sort((a, b) => {
    if (a.kind === 'gps') return -1;
    if (b.kind === 'gps') return 1;
    const da = Number.isFinite(a.distanceKm) ? a.distanceKm : 1e9;
    const db = Number.isFinite(b.distanceKm) ? b.distanceKm : 1e9;
    return da - db;
  });

  return points;
}

export function filterMapPoints(points, filter = 'all') {
  if (filter === 'favorites') return points.filter((p) => p.isFavorite || p.kind === 'gps');
  if (filter === 'spots') return points.filter((p) => p.kind === 'spot' || p.kind === 'favorite' || p.kind === 'gps');
  if (filter === 'diary') return points.filter((p) => p.catchCount > 0 || p.kind === 'diary' || p.kind === 'gps');
  return points;
}

export function destroyMap() {
  if (activeMap) {
    try { activeMap.remove(); } catch { /* ignore */ }
    activeMap = null;
    activeTileLayer = null;
    activeMarkerLayer = null;
  }
}

function pinIcon(kind, isSelected) {
  const cls = `map-pin-marker kind-${kind}${isSelected ? ' selected' : ''}`;
  const symbol = kind === 'gps' ? '●' : kind === 'favorite' ? '★' : kind === 'diary' ? '◆' : '•';
  return L.divIcon({
    className: 'map-div-icon',
    html: `<span class="${cls}" aria-hidden="true">${symbol}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function renderSheet(point) {
  if (!point) {
    return `<div class="map-sheet-empty"><p class="caption">Toque em um marcador ou em qualquer ponto do mapa para ver distância, favoritar, abrir previsão ou traçar rota.</p></div>`;
  }
  const distText = Number.isFinite(point.distanceKm) ? `${format(point.distanceKm, 1)} km de você` : `${point.lat.toFixed(3)}, ${point.lon.toFixed(3)}`;
  const kindLabel = point.kind === 'gps'
    ? 'Sua localização (GPS)'
    : point.kind === 'favorite'
      ? 'Favorito'
      : point.kind === 'diary' || point.catchCount > 0
        ? `Diário${point.catchCount ? ` · ${point.catchCount} captura${point.catchCount > 1 ? 's' : ''}` : ''}`
        : point.kind === 'custom'
          ? 'Ponto selecionado no mapa'
          : 'Ponto de pesca';
  return `<div class="map-sheet-body">
    <div class="map-sheet-info">
      <span class="badge">${escape(kindLabel)}</span>
      <h3>${escape(point.name)}</h3>
      <p class="caption">${escape(point.region || '')} · ${escape(distText)}</p>
    </div>
    <div class="map-sheet-actions">
      <button type="button" class="primary" data-map-action="forecast">${marker('compass')}Ver previsão</button>
      ${point.kind !== 'gps' ? `<button type="button" class="secondary" data-map-action="favorite">${marker('star')}${point.isFavorite ? 'Favorito' : 'Favoritar'}</button>` : ''}
      <a class="secondary map-route-link" href="${googleMapsRouteUrl(point.lat, point.lon)}" rel="noopener">${marker('navigation')}Rota no Google Maps</a>
    </div>
  </div>`;
}

export function renderOfflineMapList(points, filter = 'all') {
  const visible = filterMapPoints(points, filter).slice(0, 14);
  if (!visible.length) return `<p class="empty">Nenhum ponto neste filtro.</p>`;
  return `<div class="map-offline-list">${visible.map((p) => {
    const dist = Number.isFinite(p.distanceKm) ? `${format(p.distanceKm, 1)} km` : '—';
    return `<article class="card map-offline-item">
      <div class="map-offline-head">
        <span class="map-dot kind-${p.kind}">${p.kind === 'gps' ? marker('locate-fixed') : p.isFavorite ? marker('star') : marker('map-pin')}</span>
        <div><h3>${escape(p.name)}</h3><p class="caption">${escape(p.region)} · ${escape(dist)}</p></div>
      </div>
      <div class="map-offline-actions">
        <button type="button" class="secondary" data-do="select:${escape(p.id)}">Ver previsão</button>
        <a class="secondary map-route-link" href="${googleMapsRouteUrl(p.lat, p.lon)}" rel="noopener">${marker('navigation')}Rota</a>
      </div>
    </article>`;
  }).join('')}</div>`;
}

export function mountMap(container, state = {}, callbacks = {}) {
  destroyMap();
  if (!container) return { destroy: destroyMap, update: () => {} };

  const {
    points = [],
    center = { lat: -16.278, lon: -39.025 },
    filter = 'all',
    darkTiles = true,
    online = true,
    selectedPoint = null,
  } = state;

  const canvas = container.querySelector('#map-canvas');
  const sheet = container.querySelector('#map-sheet');
  const fallback = container.querySelector('#map-offline');

  const updateSheet = (pt) => {
    if (!sheet) return;
    sheet.innerHTML = renderSheet(pt);
    const viewBtn = sheet.querySelector('[data-map-action="forecast"]');
    if (viewBtn && pt) viewBtn.addEventListener('click', () => callbacks.onViewForecast?.(pt));
    const favBtn = sheet.querySelector('[data-map-action="favorite"]');
    if (favBtn && pt) favBtn.addEventListener('click', () => callbacks.onToggleFavorite?.(pt));
  };

  if (!online || !canvas) {
    if (canvas) canvas.hidden = true;
    if (fallback) {
      fallback.hidden = false;
      fallback.innerHTML = `<p class="data-note">${marker('info')}<span>Mapa offline: exibindo pontos mais próximos ordenados por distância.</span></p>${renderOfflineMapList(points, filter)}`;
    }
    updateSheet(selectedPoint);
    return {
      destroy: destroyMap,
      update(next) {
        if (fallback && next.points) {
          fallback.innerHTML = `<p class="data-note">${marker('info')}<span>Mapa offline: exibindo pontos mais próximos ordenados por distância.</span></p>${renderOfflineMapList(next.points, next.filter || filter)}`;
        }
        updateSheet(next.selectedPoint ?? null);
      },
    };
  }

  if (fallback) fallback.hidden = true;
  canvas.hidden = false;
  canvas.classList.toggle('tiles-dark', Boolean(darkTiles));

  const mapLat = Number.isFinite(center?.lat) ? center.lat : (points[0]?.lat ?? -15.79);
  const mapLon = Number.isFinite(center?.lon) ? center.lon : (points[0]?.lon ?? -47.88);
  activeMap = L.map(canvas, { zoomControl: true, attributionControl: true }).setView([mapLat, mapLon], 10);
  activeTileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© OpenStreetMap',
  }).addTo(activeMap);
  activeMarkerLayer = L.layerGroup().addTo(activeMap);

  const drawMarkers = (pts, currentFilter, currentSelected) => {
    if (!activeMarkerLayer) return;
    activeMarkerLayer.clearLayers();
    const visible = filterMapPoints(pts, currentFilter);
    for (const pt of visible) {
      const isSelected = Boolean(currentSelected && currentSelected.id === pt.id);
      const m = L.marker([pt.lat, pt.lon], { icon: pinIcon(pt.kind, isSelected), title: pt.name });
      m.on('click', () => {
        callbacks.onSelectPoint?.(pt);
        updateSheet(pt);
      });
      m.addTo(activeMarkerLayer);
    }
    if (currentSelected && currentSelected.kind === 'custom') {
      L.marker([currentSelected.lat, currentSelected.lon], { icon: pinIcon('custom', true), title: currentSelected.name })
        .addTo(activeMarkerLayer);
    }
  };

  drawMarkers(points, filter, selectedPoint);
  updateSheet(selectedPoint);

  activeMap.on('click', (ev) => {
    const lat = ev?.latlng?.lat;
    const lon = ev?.latlng?.lng;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const customPt = {
      id: `custom-${lat.toFixed(4)}_${lon.toFixed(4)}`,
      kind: 'custom',
      name: `Ponto ${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      region: 'Coordenada tocada no mapa',
      lat,
      lon,
      distanceKm: Number.isFinite(center?.lat) && Number.isFinite(center?.lon) ? distanceKm(center.lat, center.lon, lat, lon) : null,
      isFavorite: false,
      catchCount: 0,
    };
    callbacks.onSelectPoint?.(customPt);
    updateSheet(customPt);
  });

  setTimeout(() => { activeMap?.invalidateSize?.(); }, 80);

  return {
    destroy: destroyMap,
    update(next = {}) {
      if (!activeMap) return;
      if (typeof next.darkTiles === 'boolean') {
        canvas.classList.toggle('tiles-dark', next.darkTiles);
      }
      if (next.center && Number.isFinite(next.center.lat) && Number.isFinite(next.center.lon)) {
        activeMap.setView([next.center.lat, next.center.lon], activeMap.getZoom());
      }
      drawMarkers(next.points || points, next.filter ?? filter, next.selectedPoint ?? null);
      updateSheet(next.selectedPoint ?? null);
    },
  };
}
