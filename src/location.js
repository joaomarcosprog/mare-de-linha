import { distanceKm } from './data.js';

export const GPS_MOVE_THRESHOLD_KM = 1;
export const GPS_CACHE_TTL_MS = 30 * 60 * 1000;
export const FAVORITE_DEDUP_KM = 0.5;
export const INLAND_MARINE_KM = 25;

const DEFAULT_GPS_NAME = 'Minha localização';
const DEFAULT_GPS_REGION = 'Ponto por GPS';
const DEFAULT_STAGE1_OPTIONS = { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 };
const DEFAULT_STAGE2_OPTIONS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 };
const DEFAULT_REFINE_ACCURACY_METERS = 2000;

const BR_STATE_UF = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

const clean = (value) => (typeof value === 'string' ? value.trim() : '');
const norm = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function parseReverseGeocode(payload, fallbackName = DEFAULT_GPS_NAME) {
  const safeFallback = clean(fallbackName) || DEFAULT_GPS_NAME;
  const unresolved = {
    name: safeFallback,
    region: DEFAULT_GPS_REGION,
    city: '',
    uf: '',
    neighborhood: '',
    resolved: false,
  };
  if (!payload || typeof payload !== 'object') return unresolved;
  if (typeof payload.status === 'number' && payload.status >= 400) return unresolved;

  const admin = Array.isArray(payload.localityInfo?.administrative)
    ? payload.localityInfo.administrative.filter((item) => item && typeof item === 'object')
    : [];
  const adminByLevel = (level) => admin.find((item) => item.adminLevel === level) || null;

  const rawCity = clean(payload.city);
  const rawLocality = clean(payload.locality);
  const rawSubdivision = clean(payload.principalSubdivision);
  const rawSubCode = clean(payload.principalSubdivisionCode).toUpperCase();
  const countryCode = clean(payload.countryCode).toUpperCase();
  const countryName = clean(payload.countryName);

  const admin4 = adminByLevel(4);
  const admin4Iso = clean(admin4?.isoCode).toUpperCase();
  const admin4Name = clean(admin4?.name);
  const subdivision = rawSubdivision || admin4Name;

  const isBrazil = countryCode === 'BR'
    || rawSubCode.startsWith('BR-')
    || admin4Iso.startsWith('BR-')
    || (!countryCode && Boolean(BR_STATE_UF[norm(subdivision)]));

  let uf = '';
  if (isBrazil) {
    const isoMatch = [rawSubCode, admin4Iso].find((code) => /^BR-[A-Z]{2}$/.test(code));
    if (isoMatch) uf = isoMatch.slice(3);
    else if (BR_STATE_UF[norm(subdivision)]) uf = BR_STATE_UF[norm(subdivision)];
  }

  const isDistinctPlace = (candidate) => {
    const key = norm(candidate);
    if (!key) return false;
    if (subdivision && key === norm(subdivision)) return false;
    if (countryName && key === norm(countryName)) return false;
    return true;
  };

  let city = rawCity;
  if (!city) {
    const admin8 = clean(adminByLevel(8)?.name);
    if (admin8) {
      city = admin8;
    } else if (isDistinctPlace(rawLocality)) {
      city = rawLocality;
    } else {
      for (const level of [9, 10, 7]) {
        const candidate = clean(adminByLevel(level)?.name);
        if (isDistinctPlace(candidate)) {
          city = candidate;
          break;
        }
      }
    }
  }

  const neighborhood = rawLocality
    && norm(rawLocality) !== norm(city)
    && isDistinctPlace(rawLocality)
    ? rawLocality
    : '';

  if (isBrazil) {
    if (!city && !subdivision && !uf) return unresolved;
    const name = city
      ? (uf ? `${city}, ${uf}` : (subdivision && norm(subdivision) !== norm(city) ? `${city}, ${subdivision}` : city))
      : (subdivision || uf);
    const region = uf || subdivision || DEFAULT_GPS_REGION;
    return { name, region, city, uf, neighborhood, resolved: true };
  }

  if (!city && !subdivision && !countryName) return unresolved;
  const subDiff = subdivision && norm(subdivision) !== norm(city) ? subdivision : '';
  const suffix = countryCode || subDiff;
  const name = city
    ? (suffix ? `${city}, ${suffix}` : city)
    : (subdivision
      ? (countryCode ? `${subdivision}, ${countryCode}` : subdivision)
      : countryName);
  const region = subDiff || countryName || countryCode || DEFAULT_GPS_REGION;
  return { name, region, city, uf: '', neighborhood, resolved: true };
}

export function shouldRefreshGpsCache(prevGps, nextCoords, cacheStamp, now = Date.now()) {
  const nowMs = Number.isFinite(now) ? now : Date.now();
  const hasValidStamp = typeof cacheStamp === 'number' && Number.isFinite(cacheStamp) && cacheStamp > 0;
  const cacheAgeMs = hasValidStamp ? Math.max(0, nowMs - cacheStamp) : Infinity;

  const nextLat = nextCoords?.lat ?? nextCoords?.latitude;
  const nextLon = nextCoords?.lon ?? nextCoords?.longitude;
  const hasNext = Number.isFinite(nextLat) && Number.isFinite(nextLon);
  const hasPrev = Boolean(prevGps && Number.isFinite(prevGps.lat) && Number.isFinite(prevGps.lon));

  if (!hasPrev) {
    return { movedKm: Infinity, cacheAgeMs, shouldInvalidate: true, shouldGeocode: true };
  }

  const movedKm = hasNext ? distanceKm(prevGps.lat, prevGps.lon, nextLat, nextLon) : 0;
  const shouldInvalidate = movedKm > GPS_MOVE_THRESHOLD_KM || cacheAgeMs > GPS_CACHE_TTL_MS;

  const prevName = clean(prevGps.name);
  const hasResolvedName = Boolean(prevName && prevName !== DEFAULT_GPS_NAME);
  const hasGeocodedCoords = Number.isFinite(prevGps.geocodedLat) && Number.isFinite(prevGps.geocodedLon);
  const geocodedMovedKm = hasNext && hasGeocodedCoords
    ? distanceKm(prevGps.geocodedLat, prevGps.geocodedLon, nextLat, nextLon)
    : movedKm;
  const shouldGeocode = !hasResolvedName
    || movedKm > GPS_MOVE_THRESHOLD_KM
    || geocodedMovedKm > GPS_MOVE_THRESHOLD_KM;

  return { movedKm, cacheAgeMs, shouldInvalidate, shouldGeocode };
}

export function findNearbySpot(places, lat, lon, maxKm = FAVORITE_DEDUP_KM) {
  if (!Array.isArray(places) || !places.length) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(maxKm) || maxKm <= 0) return null;
  let best = null;
  let bestDist = maxKm;
  for (const spot of places) {
    if (!spot || typeof spot !== 'object' || spot.id === 'gps') continue;
    if (!Number.isFinite(spot.lat) || !Number.isFinite(spot.lon)) continue;
    const dist = distanceKm(lat, lon, spot.lat, spot.lon);
    if (dist < bestDist) {
      bestDist = dist;
      best = spot;
    }
  }
  return best;
}

function sanitizeFavorites(favorites) {
  if (!Array.isArray(favorites)) return [];
  return [...new Set(favorites.filter((id) => typeof id === 'string' && id && id !== 'gps'))];
}

export function isGpsFavorited(gps, allPlaces, favorites) {
  if (!gps || !Number.isFinite(gps.lat) || !Number.isFinite(gps.lon)) return false;
  const favSet = new Set(sanitizeFavorites(favorites));
  if (!favSet.size || !Array.isArray(allPlaces)) return false;
  const favPlaces = allPlaces.filter((spot) => spot && spot.id !== 'gps' && favSet.has(spot.id));
  return Boolean(findNearbySpot(favPlaces, gps.lat, gps.lon, FAVORITE_DEDUP_KM));
}

export function snapshotGpsFavorite(gps, allPlaces, favorites, now = Date.now()) {
  if (!gps || !Number.isFinite(gps.lat) || !Number.isFinite(gps.lon)) return null;
  const baseFavs = sanitizeFavorites(favorites);
  const favSet = new Set(baseFavs);
  const candidates = Array.isArray(allPlaces) ? allPlaces.filter((spot) => spot && spot.id !== 'gps') : [];

  const favCandidates = candidates.filter((spot) => favSet.has(spot.id));
  const nearbyFav = findNearbySpot(favCandidates, gps.lat, gps.lon, FAVORITE_DEDUP_KM);
  if (nearbyFav) {
    return {
      action: 'removed',
      spot: nearbyFav,
      createdCustom: null,
      favorites: baseFavs.filter((id) => id !== nearbyFav.id),
    };
  }

  const nearbyAny = findNearbySpot(candidates, gps.lat, gps.lon, FAVORITE_DEDUP_KM);
  if (nearbyAny) {
    return {
      action: 'added',
      spot: nearbyAny,
      createdCustom: null,
      favorites: [...baseFavs, nearbyAny.id],
    };
  }

  const stamp = Number.isFinite(now) ? now : Date.now();
  const createdCustom = {
    id: `custom-${gps.lat.toFixed(4)}_${gps.lon.toFixed(4)}-${stamp}`,
    name: clean(gps.name) || DEFAULT_GPS_NAME,
    region: clean(gps.region) || DEFAULT_GPS_REGION,
    lat: gps.lat,
    lon: gps.lon,
    zone: gps.zone || null,
  };
  return {
    action: 'added',
    spot: createdCustom,
    createdCustom,
    favorites: [...baseFavs, createdCustom.id],
  };
}

export function evaluateAutoRiver({
  userProfileId,
  placeId,
  lat,
  lon,
  marineData,
  marineFailed = false,
  weatherFailed = false,
  manualOverride = false,
} = {}) {
  const marineGridDistance = Number.isFinite(lat) && Number.isFinite(lon)
    && Number.isFinite(marineData?.latitude) && Number.isFinite(marineData?.longitude)
    ? distanceKm(lat, lon, marineData.latitude, marineData.longitude)
    : null;

  const hasValidWaves = Array.isArray(marineData?.hourly?.wave_height)
    ? marineData.hourly.wave_height.some(Number.isFinite)
    : Array.isArray(marineData?.rows)
      ? marineData.rows.some((row) => Number.isFinite(row?.wave_height))
      : false;

  if (userProfileId === 'river') {
    return { autoProfile: null, marineGridDistance, hasValidWaves, reason: null };
  }
  if (manualOverride === true) {
    return { autoProfile: null, marineGridDistance, hasValidWaves, reason: null };
  }
  if (Boolean(marineFailed) && Boolean(weatherFailed)) {
    return { autoProfile: null, marineGridDistance, hasValidWaves, reason: null };
  }
  if (placeId === 'saofrancisco') {
    return { autoProfile: 'river', marineGridDistance, hasValidWaves, reason: 'river-spot' };
  }
  if (marineData && typeof marineData === 'object') {
    if (marineGridDistance !== null && marineGridDistance > INLAND_MARINE_KM) {
      return { autoProfile: 'river', marineGridDistance, hasValidWaves, reason: 'inland-distance' };
    }
    if (!hasValidWaves) {
      return { autoProfile: 'river', marineGridDistance, hasValidWaves, reason: 'no-waves' };
    }
    return { autoProfile: null, marineGridDistance, hasValidWaves, reason: null };
  }
  return { autoProfile: null, marineGridDistance, hasValidWaves, reason: null };
}

let gpsInFlight = null;

function requestPosition(geo, positionOptions, stage) {
  return new Promise((resolve, reject) => {
    try {
      geo.getCurrentPosition(
        (pos) => {
          const lat = pos?.coords?.latitude;
          const lon = pos?.coords?.longitude;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            reject(Object.assign(new Error('Coordenadas inválidas retornadas pelo GPS.'), { code: 2 }));
            return;
          }
          const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
          resolve({ lat, lon, accuracy, stage });
        },
        (err) => reject(err || Object.assign(new Error('Falha ao obter localização.'), { code: 2 })),
        positionOptions,
      );
    } catch (err) {
      reject(err);
    }
  });
}

export function acquireGpsPosition(geo = globalThis.navigator?.geolocation, options = {}) {
  if (!geo || typeof geo.getCurrentPosition !== 'function') {
    return Promise.reject(Object.assign(new Error('Geolocalização indisponível.'), { code: 0 }));
  }
  if (gpsInFlight) return gpsInFlight;

  const stage1Opts = { ...DEFAULT_STAGE1_OPTIONS, ...(options?.stage1 || {}) };
  const stage2Opts = { ...DEFAULT_STAGE2_OPTIONS, ...(options?.stage2 || {}) };
  const refineThreshold = Number.isFinite(options?.refineAccuracyMeters)
    ? options.refineAccuracyMeters
    : DEFAULT_REFINE_ACCURACY_METERS;

  gpsInFlight = (async () => {
    try {
      let stage1Result;
      try {
        stage1Result = await requestPosition(geo, stage1Opts, 1);
      } catch (err) {
        if (err?.code === 1) throw err;
        return await requestPosition(geo, stage2Opts, 2);
      }

      if (Number.isFinite(stage1Result.accuracy) && stage1Result.accuracy > refineThreshold) {
        const refinedPromise = requestPosition(geo, stage2Opts, 2).catch(() => null);
        return { ...stage1Result, refinedPromise };
      }
      return stage1Result;
    } finally {
      gpsInFlight = null;
    }
  })();

  return gpsInFlight;
}
