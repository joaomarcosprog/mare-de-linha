import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('.', import.meta.url));

async function loadModule(entryPoint) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

const [guideMod, dataMod, locationMod] = await Promise.all([
  loadModule('src/guide.js'),
  loadModule('src/data.js'),
  loadModule('src/location.js'),
]);

// Combined bundle check: proves zero circular dependency or TDZ errors across data + guide + location
const combinedBundle = await build({
  absWorkingDir: root,
  stdin: {
    contents: `
      export * as data from './src/data.js';
      export * as guide from './src/guide.js';
      export * as location from './src/location.js';
    `,
    resolveDir: root,
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const combined = await import(`data:text/javascript;base64,${Buffer.from(combinedBundle.outputFiles[0].contents).toString('base64')}`);
assert.equal(combined.data.shiftHours, combined.guide.shiftHours);

// ============================================================================
// 1. Existing src/guide.js tests (preserved verbatim)
// ============================================================================
const { evaluateHour, guideForecast, grade, profiles, shiftHours } = guideMod;

const trust = {weather:true,marine:true,river:true,waves:true,current:true,wind:true,rain:true,visibility:true,tide:true};
const weather = {wind_speed_10m:10,wind_gusts_10m:14,weather_code:1,precipitation_probability:5,precipitation:0,visibility:16000};
const marine = {wave_height:.6,wave_period:6,ocean_current_velocity:.42};
const sky = {sunUp:'05:14',sunDown:'17:31',phase:'Cheia'};
const base = {weather,marine,sky,tide:{name:'Enchendo',change:.1},minute:700,solunar:[{start:690,end:750,major:true}],trust};
const rate = (profile,changes={}) => evaluateHour(profiles[profile],{...base,...changes});
for (const [id,profile] of Object.entries(profiles)) {
  assert.equal(Object.values(profile.weights).reduce((a,b)=>a+b),100,id);
  const result = rate(id);
  assert.ok(result.score >= 60 && result.score <= 100,`${id} score: ${result.score}`);
}
assert.ok(rate('beach').score > rate('rocks').score);
assert.equal(rate('beach',{marine:{wave_height:null}}).state,'unknown');
assert.equal(rate('river',{marine:{wave_height:6}}).hazards.length,0);
assert.equal(rate('river',{trust:{...trust,marine:false},marine:{}}).state,'excellent');
assert.equal(rate('boat',{weather:{...weather,visibility:null}}).state,'unknown');
assert.equal(rate('boat',{weather:{...weather,visibility:900}}).state,'risk');
assert.equal(rate('rocks',{marine:{...marine,wave_height:.8,wave_period:11}}).hazards[0].code,'swell');
assert.equal(rate('rocks',{marine:{...marine,wave_height:.9,wave_period:null},trust:{...trust}}).state,'unknown');
assert.equal(rate('beach',{weather:{...weather,weather_code:95},marine:{}}).hazards[0].code,'storm');
assert.equal(rate('beach',{weather:{...weather,weather_code:95}}).score,null);
assert.equal(rate('beach',{trust:{...trust,weather:false}}).state,'unknown');
assert.equal(rate('beach',{weather:{...weather,wind_speed_10m:0,wind_gusts_10m:0}}).state,'excellent');
assert.equal(rate('beach',{weather:{...weather,precipitation:null,precipitation_probability:null}}).score,null);
for (const [score,state] of [[0,'poor'],[41,'poor'],[42,'weak'],[60,'regular'],[74,'good'],[88,'excellent'],[null,'unknown']]) assert.equal(grade(score),state);

const now = Date.parse('2026-11-25T17:25:00Z');
const current = '2026-11-25T14:25';
const dates = Array.from({length:145},(_,i)=>shiftHours('2026-11-25T00:00',i));
const params = {
  place:{id:'salvador',lat:-12.9733,lon:-38.5167},zone:'America/Bahia',profileId:'beach',now,current,selected:current.slice(0,10),
  weatherEntry:{stamp:now},marineEntry:{stamp:now,data:{latitude:-12.97,longitude:-38.51}},river:[],
  weather:dates.map((time)=>({time,...weather,weather_code:time==='2026-11-25T15:00'?95:1})),
  marine:dates.map((time)=>({time,...marine,sea_level_height_msl:0})),
};
const plan = guideForecast(params);
assert.equal(plan.plan.length,7);
assert.ok(plan.tide.official);
assert.equal(plan.next.length,7);
assert.equal(plan.next[0].time,'2026-11-25T14:00');
assert.equal(plan.next[1].state,'risk');
assert.ok(plan.selectedPlan.best);
assert.ok(plan.selectedPlan.best.from >= current);
assert.ok(plan.selectedPlan.best.first.time >= '2026-11-25T16:00');
assert.equal(guideForecast({...params,weatherEntry:{stamp:now-9*3600000}}).best,undefined);
assert.equal(guideForecast({...params,marineEntry:{stamp:now,data:{latitude:-15,longitude:-37}}}).reference.state,'unknown');
assert.equal(shiftHours('2026-11-25T23:00',1),'2026-11-26T00:00');

// ============================================================================
// 2. Contract export surface verification (src/data.js, src/guide.js, src/location.js)
// ============================================================================
const expectedDataExports = [
  'spots', 'urls', 'officialStations', 'chmSource', 'weatherFields', 'marineFields',
  'minuteLabel', 'plusDay', 'shiftHours', 'prettyDate', 'distanceKm', 'pressureDelta3h',
  'localStamp', 'localMidnight', 'clockMinute', 'format', 'compass', 'condition',
  'requestJson', 'reverseGeocodeRequest', 'forecastRequest', 'riverRequest',
  'riverRows', 'forecastRows', 'tides', 'astronomy',
];
for (const key of expectedDataExports) {
  assert.notEqual(dataMod[key], undefined, `src/data.js missing export: ${key}`);
}
assert.ok(dataMod.urls.bigdatacloud.startsWith('https://'), 'urls.bigdatacloud must be HTTPS');
assert.equal(dataMod.spots.length, 9);
assert.ok(dataMod.localMidnight('2026-11-25', 'America/Bahia') instanceof Date);

const expectedGuideExports = [
  'profiles', 'levels', 'grade', 'shiftHours', 'warningSignals',
  'evaluateHour', 'guideForecast', 'dayPlan', 'windowLabel', 'deltaText',
];
for (const key of expectedGuideExports) {
  assert.notEqual(guideMod[key], undefined, `src/guide.js missing export: ${key}`);
}
assert.deepEqual(
  Object.keys(guideMod.profiles).sort(),
  ['beach', 'boat', 'estuary', 'mangrove', 'offshore', 'river', 'rocks'],
);
assert.equal(guideMod.warningSignals(profiles.beach, { ...weather, weather_code: 95 }, marine).hazards[0].code, 'storm');
assert.equal(guideMod.dayPlan('2026-11-25', plan.hours('2026-11-25'), current).date, '2026-11-25');

// ============================================================================
// 3. src/data.js unit tests (distanceKm, pressureDelta3h, reverseGeocodeRequest)
// ============================================================================
const { distanceKm, pressureDelta3h, reverseGeocodeRequest } = dataMod;

// distanceKm
assert.equal(distanceKm(-16.278, -39.025, -16.278, -39.025), 0);
const salvadorBarra = distanceKm(-12.9733, -38.5167, -13.010, -38.532);
assert.ok(salvadorBarra > 4.2 && salvadorBarra < 4.6, `Salvador-Barra: ${salvadorBarra}`);
const cabraliaPorto = distanceKm(-16.278, -39.025, -16.429, -39.044);
assert.ok(cabraliaPorto > 16.5 && cabraliaPorto < 17.3, `Cabrália-Porto Seguro: ${cabraliaPorto}`);
const eqOneDeg = distanceKm(0, 0, 1, 0);
assert.ok(Math.abs(eqOneDeg - 111.195) < 0.05, `Equatorial 1 deg: ${eqOneDeg}`);
assert.equal(
  distanceKm(-16.278, -39.025, -12.9733, -38.5167),
  distanceKm(-12.9733, -38.5167, -16.278, -39.025),
);
const antimeridian = distanceKm(0, 179.9, 0, -179.9);
assert.ok(Math.abs(antimeridian - 22.239) < 0.05, `Antimeridian: ${antimeridian}`);
for (const bad of [
  [null, -38, -12, -38],
  [-12, undefined, -12, -38],
  [-12, -38, NaN, -38],
  [-12, -38, -12, Infinity],
  ['-12', -38, -12, -38],
]) {
  const d = distanceKm(...bad);
  assert.ok(Number.isNaN(d), `Expected NaN for ${JSON.stringify(bad)}, got ${d}`);
  assert.equal(d < 0.5, false);
  assert.equal(d <= 25, false);
}

// pressureDelta3h
const pressureArray = [
  { time: '2026-11-25T22:00', pressure_msl: 1012.1 },
  { time: '2026-11-26T01:00', pressure_msl: 1013.2 },
  { time: '2026-11-26T04:00', pressure_msl: 1010.6 },
  { time: '2026-11-26T07:00', pressure_msl: 1010.6 },
  { time: '2026-11-26T10:00', pressure_msl: null },
];
assert.equal(pressureDelta3h(pressureArray, '2026-11-26T01:00'), 1.1); // IEEE-754 exact & day rollover
assert.equal(pressureDelta3h(pressureArray, '2026-11-26T04:00'), -2.6);
const steadyDelta = pressureDelta3h(pressureArray, '2026-11-26T07:00');
assert.equal(steadyDelta, 0);
assert.ok(Object.is(steadyDelta, 0));
assert.equal(pressureDelta3h(pressureArray, '2026-11-26T10:00'), null);
assert.equal(pressureDelta3h(pressureArray, '2026-11-25T22:00'), null);
assert.equal(pressureDelta3h(pressureArray, '2026-11-26T13:00'), null);

// Map with nested weather.pressure_msl (guideForecast().rows shape)
const pressureMap = new Map([
  ['2026-12-31T22:00', { time: '2026-12-31T22:00', weather: { pressure_msl: 1009.5 } }],
  ['2027-01-01T01:00', { time: '2027-01-01T01:00', weather: { pressure_msl: 1013.0 } }],
]);
assert.equal(pressureDelta3h(pressureMap, '2027-01-01T01:00'), 3.5);

// Plain dictionary object + prototype safety
const pressureObj = {
  '2026-11-25T09:00': { pressure_msl: 1015.0 },
  '2026-11-25T12:00': { pressure_msl: 1012.5 },
};
assert.equal(pressureDelta3h(pressureObj, '2026-11-25T12:00'), -2.5);
assert.equal(pressureDelta3h(pressureObj, 'toString'), null);
assert.equal(pressureDelta3h(null, '2026-11-25T12:00'), null);
assert.equal(pressureDelta3h(pressureArray, 'not-a-timestamp'), null);
assert.equal(pressureDelta3h(pressureArray, null), null);

// reverseGeocodeRequest
{
  let seenUrl = '';
  let seenSignal = null;
  const payload = { city: 'Santa Cruz Cabrália', principalSubdivisionCode: 'BR-BA', countryCode: 'BR' };
  const result = await reverseGeocodeRequest(-16.278, -39.025, async (url, init) => {
    seenUrl = url;
    seenSignal = init?.signal;
    return { ok: true, status: 200, json: async () => payload };
  });
  assert.equal(
    seenUrl,
    'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=-16.278&longitude=-39.025&localityLanguage=pt',
  );
  assert.ok(seenSignal instanceof AbortSignal);
  assert.deepEqual(result, payload);

  await assert.rejects(
    reverseGeocodeRequest(-16.278, -39.025, async () => ({ ok: false, status: 503, json: async () => ({}) })),
    /HTTP 503/,
  );

  // Timeout abort test using short timeoutMs
  let abortedObserved = false;
  await assert.rejects(
    reverseGeocodeRequest(
      -16.278,
      -39.025,
      (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          abortedObserved = true;
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      }),
      25,
    ),
    /Aborted/,
  );
  assert.equal(abortedObserved, true);

  // Invalid coordinates reject asynchronously without invoking fetchImpl
  let fetchCalled = false;
  const guardedFetch = async () => { fetchCalled = true; return { ok: true, json: async () => ({}) }; };
  for (const [lat, lon] of [[NaN, -39], [-16, null], [91, -39], [-16, -181]]) {
    await assert.rejects(reverseGeocodeRequest(lat, lon, guardedFetch), RangeError);
  }
  assert.equal(fetchCalled, false);
}

// ============================================================================
// 4. src/location.js unit tests
// ============================================================================
const {
  GPS_MOVE_THRESHOLD_KM,
  GPS_CACHE_TTL_MS,
  FAVORITE_DEDUP_KM,
  INLAND_MARINE_KM,
  parseReverseGeocode,
  shouldRefreshGpsCache,
  findNearbySpot,
  snapshotGpsFavorite,
  isGpsFavorited,
  evaluateAutoRiver,
  acquireGpsPosition,
} = locationMod;

// Constants
assert.equal(GPS_MOVE_THRESHOLD_KM, 1);
assert.equal(GPS_CACHE_TTL_MS, 30 * 60 * 1000);
assert.equal(FAVORITE_DEDUP_KM, 0.5);
assert.equal(INLAND_MARINE_KM, 25);

// parseReverseGeocode
assert.deepEqual(
  parseReverseGeocode({
    city: 'Santa Cruz Cabrália',
    locality: 'Santa Cruz Cabrália',
    principalSubdivision: 'Bahia',
    principalSubdivisionCode: 'BR-BA',
    countryCode: 'BR',
  }),
  {
    name: 'Santa Cruz Cabrália, BA',
    region: 'BA',
    city: 'Santa Cruz Cabrália',
    uf: 'BA',
    neighborhood: '',
    resolved: true,
  },
);

assert.deepEqual(
  parseReverseGeocode({
    city: 'Salvador',
    locality: 'Barra',
    principalSubdivision: 'Bahia',
    principalSubdivisionCode: 'BR-BA',
    countryCode: 'BR',
  }),
  {
    name: 'Salvador, BA',
    region: 'BA',
    city: 'Salvador',
    uf: 'BA',
    neighborhood: 'Barra',
    resolved: true,
  },
);

// Missing principalSubdivisionCode -> fallback to 27-state BR map
assert.deepEqual(
  parseReverseGeocode({
    city: 'Santos',
    locality: 'Gonzaga',
    principalSubdivision: 'São Paulo',
    countryCode: 'BR',
  }),
  {
    name: 'Santos, SP',
    region: 'SP',
    city: 'Santos',
    uf: 'SP',
    neighborhood: 'Gonzaga',
    resolved: true,
  },
);

// Missing principalSubdivisionCode -> fallback to adminLevel 4 isoCode
assert.deepEqual(
  parseReverseGeocode({
    city: 'Recife',
    countryCode: 'BR',
    localityInfo: {
      administrative: [{ adminLevel: 4, name: 'Pernambuco', isoCode: 'BR-PE' }],
    },
  }),
  {
    name: 'Recife, PE',
    region: 'PE',
    city: 'Recife',
    uf: 'PE',
    neighborhood: '',
    resolved: true,
  },
);

// Rural BR: empty city -> prefers adminLevel 8 over adminLevel 6 and preserves distinct locality as neighborhood
assert.deepEqual(
  parseReverseGeocode({
    city: '',
    locality: 'Coroa Vermelha',
    principalSubdivision: 'Bahia',
    principalSubdivisionCode: 'BR-BA',
    countryCode: 'BR',
    localityInfo: {
      administrative: [
        { adminLevel: 4, name: 'Bahia', isoCode: 'BR-BA' },
        { adminLevel: 6, name: 'Região Geográfica Intermediária de Ilhéus-Itabuna' },
        { adminLevel: 8, name: 'Santa Cruz Cabrália' },
      ],
    },
  }),
  {
    name: 'Santa Cruz Cabrália, BA',
    region: 'BA',
    city: 'Santa Cruz Cabrália',
    uf: 'BA',
    neighborhood: 'Coroa Vermelha',
    resolved: true,
  },
);

// Rural BR without city or adminLevel 8 -> falls back to locality
assert.deepEqual(
  parseReverseGeocode({
    city: '',
    locality: 'Caraíva',
    principalSubdivision: 'Bahia',
    principalSubdivisionCode: 'BR-BA',
    countryCode: 'BR',
  }),
  {
    name: 'Caraíva, BA',
    region: 'BA',
    city: 'Caraíva',
    uf: 'BA',
    neighborhood: '',
    resolved: true,
  },
);

// Remote state-only BR payload
assert.deepEqual(
  parseReverseGeocode({
    city: '',
    locality: '',
    principalSubdivision: 'Bahia',
    principalSubdivisionCode: 'BR-BA',
    countryCode: 'BR',
  }),
  {
    name: 'Bahia',
    region: 'BA',
    city: '',
    uf: 'BA',
    neighborhood: '',
    resolved: true,
  },
);

// Non-BR Uruguay
assert.deepEqual(
  parseReverseGeocode({
    city: 'Punta del Este',
    locality: 'Punta del Este',
    principalSubdivision: 'Maldonado',
    principalSubdivisionCode: 'UY-MA',
    countryCode: 'UY',
    countryName: 'Uruguai',
  }),
  {
    name: 'Punta del Este, UY',
    region: 'Maldonado',
    city: 'Punta del Este',
    uf: '',
    neighborhood: '',
    resolved: true,
  },
);

// Non-BR duplicate avoidance ('Lisboa, Lisboa' prevented)
const lisbon = parseReverseGeocode({
  city: 'Lisboa',
  locality: 'Lisboa',
  principalSubdivision: 'Lisboa',
  countryCode: 'PT',
  countryName: 'Portugal',
});
assert.deepEqual(lisbon, {
  name: 'Lisboa, PT',
  region: 'Portugal',
  city: 'Lisboa',
  uf: '',
  neighborhood: '',
  resolved: true,
});

// Null / empty / error / fallback payloads
for (const badPayload of [null, undefined, {}, { status: 400, description: 'Invalid' }, 'offline']) {
  assert.deepEqual(parseReverseGeocode(badPayload), {
    name: 'Minha localização',
    region: 'Ponto por GPS',
    city: '',
    uf: '',
    neighborhood: '',
    resolved: false,
  });
}
assert.equal(parseReverseGeocode(null, 'Santa Cruz Cabrália, BA').name, 'Santa Cruz Cabrália, BA');
assert.equal(parseReverseGeocode(null, '   ').name, 'Minha localização');

// shouldRefreshGpsCache
const t0 = 1_750_000_000_000;
const cabraliaGps = {
  id: 'gps',
  name: 'Santa Cruz Cabrália, BA',
  region: 'BA',
  lat: -16.278,
  lon: -39.025,
  zone: null,
};

// No prevGps
const firstCheck = shouldRefreshGpsCache(null, { lat: -16.278, lon: -39.025 }, t0 - 1000, t0);
assert.equal(firstCheck.movedKm, Infinity);
assert.equal(firstCheck.shouldInvalidate, true);
assert.equal(firstCheck.shouldGeocode, true);

// Stationary + fresh + resolved
const freshSame = shouldRefreshGpsCache(cabraliaGps, { lat: -16.278, lon: -39.025 }, t0 - 60_000, t0);
assert.equal(freshSame.movedKm, 0);
assert.equal(freshSame.cacheAgeMs, 60_000);
assert.equal(freshSame.shouldInvalidate, false);
assert.equal(freshSame.shouldGeocode, false);

// Stationary + fresh + unresolved default name -> retry geocode without invalidating forecast
const unresolvedNameCheck = shouldRefreshGpsCache(
  { ...cabraliaGps, name: 'Minha localização' },
  { latitude: -16.278, longitude: -39.025 },
  t0 - 60_000,
  t0,
);
assert.equal(unresolvedNameCheck.shouldInvalidate, false);
assert.equal(unresolvedNameCheck.shouldGeocode, true);

// Movement boundary: <= 1 km vs > 1 km
const degPerKm = 180 / (Math.PI * 6371);
const under1km = shouldRefreshGpsCache(
  cabraliaGps,
  { lat: cabraliaGps.lat + 0.999 * degPerKm, lon: cabraliaGps.lon },
  t0 - 10_000,
  t0,
);
assert.ok(under1km.movedKm <= 1);
assert.equal(under1km.shouldInvalidate, false);
assert.equal(under1km.shouldGeocode, false);

const over1km = shouldRefreshGpsCache(
  cabraliaGps,
  { lat: cabraliaGps.lat + 1.05 * degPerKm, lon: cabraliaGps.lon },
  t0 - 10_000,
  t0,
);
assert.ok(over1km.movedKm > 1);
assert.equal(over1km.shouldInvalidate, true);
assert.equal(over1km.shouldGeocode, true);

// TTL boundary: exact 30 min (strict >) vs 30 min + 1 ms
const exactTtl = shouldRefreshGpsCache(cabraliaGps, { lat: -16.278, lon: -39.025 }, t0 - GPS_CACHE_TTL_MS, t0);
assert.equal(exactTtl.cacheAgeMs, GPS_CACHE_TTL_MS);
assert.equal(exactTtl.shouldInvalidate, false);
assert.equal(exactTtl.shouldGeocode, false);

const staleTtl = shouldRefreshGpsCache(cabraliaGps, { lat: -16.278, lon: -39.025 }, t0 - GPS_CACHE_TTL_MS - 1, t0);
assert.equal(staleTtl.cacheAgeMs, GPS_CACHE_TTL_MS + 1);
assert.equal(staleTtl.shouldInvalidate, true);
assert.equal(staleTtl.shouldGeocode, false);

// Missing / <= 0 / invalid cacheStamp
for (const badStamp of [null, undefined, NaN, Infinity, 0, -500]) {
  const res = shouldRefreshGpsCache(cabraliaGps, { lat: -16.278, lon: -39.025 }, badStamp, t0);
  assert.equal(res.cacheAgeMs, Infinity);
  assert.equal(res.shouldInvalidate, true);
}

// Clock skew (now < cacheStamp) -> clamped to 0
const skewed = shouldRefreshGpsCache(cabraliaGps, { lat: -16.278, lon: -39.025 }, t0 + 15_000, t0);
assert.equal(skewed.cacheAgeMs, 0);
assert.equal(skewed.shouldInvalidate, false);

// Cumulative drift from geocodedLat/geocodedLon triggers geocode even if last step < 1 km
const drifted = shouldRefreshGpsCache(
  { ...cabraliaGps, geocodedLat: cabraliaGps.lat - 0.8 * degPerKm, geocodedLon: cabraliaGps.lon },
  { lat: cabraliaGps.lat + 0.4 * degPerKm, lon: cabraliaGps.lon },
  t0 - 60_000,
  t0,
);
assert.ok(drifted.movedKm < 1);
assert.equal(drifted.shouldInvalidate, false);
assert.equal(drifted.shouldGeocode, true);

// findNearbySpot
const testSpots = [
  { id: 'gps', name: 'GPS', lat: -16.278, lon: -39.025 },
  { id: 'far-spot', name: 'Longe', lat: -16.278 + 0.52 * degPerKm, lon: -39.025 },
  { id: 'mid-spot', name: 'Médio', lat: -16.278 + 0.35 * degPerKm, lon: -39.025 },
  { id: 'near-spot', name: 'Perto', lat: -16.278 + 0.12 * degPerKm, lon: -39.025 },
  { id: 'broken', name: 'Quebrado', lat: NaN, lon: -39.025 },
  null,
];
assert.equal(findNearbySpot(testSpots, -16.278, -39.025)?.id, 'near-spot');
assert.equal(findNearbySpot([{ id: 'gps', lat: -16.278, lon: -39.025 }], -16.278, -39.025), null);
assert.equal(
  findNearbySpot([{ id: 'edge', lat: -16.278 + 0.501 * degPerKm, lon: -39.025 }], -16.278, -39.025),
  null,
);
assert.equal(
  findNearbySpot([{ id: 'inside', lat: -16.278 + 0.48 * degPerKm, lon: -39.025 }], -16.278, -39.025)?.id,
  'inside',
);
assert.equal(findNearbySpot(testSpots, -16.278, -39.025, 0), null);
assert.equal(findNearbySpot(null, -16.278, -39.025), null);
assert.equal(findNearbySpot(testSpots, NaN, -39.025), null);

// snapshotGpsFavorite & isGpsFavorited
{
  // 1) New custom snapshot when no nearby spot exists
  const initialPlaces = dataMod.spots.filter((s) => s.id !== 'cabralia');
  const initialFavs = ['belmonte', 'gps']; // corrupted 'gps' must be stripped
  assert.equal(isGpsFavorited(cabraliaGps, initialPlaces, initialFavs), false);

  const snap1 = snapshotGpsFavorite(cabraliaGps, initialPlaces, initialFavs, 1750000000000);
  assert.equal(snap1.action, 'added');
  assert.ok(snap1.createdCustom);
  assert.equal(snap1.createdCustom.id, 'custom--16.2780_-39.0250-1750000000000');
  assert.equal(snap1.createdCustom.name, 'Santa Cruz Cabrália, BA');
  assert.equal(snap1.createdCustom.region, 'BA');
  assert.equal(snap1.favorites.includes('gps'), false);
  assert.equal(snap1.favorites.includes(snap1.createdCustom.id), true);
  // Immutability check
  assert.equal(initialPlaces.length, dataMod.spots.length - 1);
  assert.deepEqual(initialFavs, ['belmonte', 'gps']);

  const withCustom = [...initialPlaces, snap1.createdCustom];
  assert.equal(isGpsFavorited(cabraliaGps, withCustom, snap1.favorites), true);

  // Toggling again removes the custom snapshot without creating a duplicate
  const snap2 = snapshotGpsFavorite(cabraliaGps, withCustom, snap1.favorites, 1750000005000);
  assert.equal(snap2.action, 'removed');
  assert.equal(snap2.spot.id, snap1.createdCustom.id);
  assert.equal(snap2.createdCustom, null);
  assert.deepEqual(snap2.favorites, ['belmonte']);
  assert.equal(isGpsFavorited(cabraliaGps, withCustom, snap2.favorites), false);

  // 2) Dedup against existing spot < 0.5 km (Porto Seguro)
  const nearPortoGps = {
    id: 'gps',
    name: 'Porto Seguro, BA',
    region: 'BA',
    lat: -16.429 + 0.1 * degPerKm,
    lon: -39.044,
    zone: null,
  };
  const dedupAdd = snapshotGpsFavorite(nearPortoGps, initialPlaces, []);
  assert.equal(dedupAdd.action, 'added');
  assert.equal(dedupAdd.spot.id, 'portoseguro');
  assert.equal(dedupAdd.createdCustom, null);
  assert.deepEqual(dedupAdd.favorites, ['portoseguro']);

  // 3) Dual-spot consistency: non-fav spot at 100m + fav spot at 300m
  const dualPlaces = [
    { id: 'spot-100m', name: 'Perto 100m', region: 'BA', lat: -16.278 + 0.1 * degPerKm, lon: -39.025, zone: null },
    { id: 'spot-300m', name: 'Fav 300m', region: 'BA', lat: -16.278 + 0.3 * degPerKm, lon: -39.025, zone: null },
  ];
  assert.equal(isGpsFavorited(cabraliaGps, dualPlaces, ['spot-300m']), true);
  const dualRemove = snapshotGpsFavorite(cabraliaGps, dualPlaces, ['spot-300m']);
  assert.equal(dualRemove.action, 'removed');
  assert.equal(dualRemove.spot.id, 'spot-300m');
  assert.deepEqual(dualRemove.favorites, []);
  assert.equal(isGpsFavorited(cabraliaGps, dualPlaces, dualRemove.favorites), false);

  const dualReAdd = snapshotGpsFavorite(cabraliaGps, dualPlaces, dualRemove.favorites);
  assert.equal(dualReAdd.action, 'added');
  assert.equal(dualReAdd.spot.id, 'spot-100m');
  assert.deepEqual(dualReAdd.favorites, ['spot-100m']);
  assert.equal(isGpsFavorited(cabraliaGps, dualPlaces, dualReAdd.favorites), true);

  // 4) Invalid GPS
  assert.equal(isGpsFavorited(null, initialPlaces, ['salvador']), false);
  assert.equal(snapshotGpsFavorite({ lat: NaN, lon: -39 }, initialPlaces, []), null);
}

// evaluateAutoRiver
{
  const coastalMarine = {
    latitude: -16.28,
    longitude: -39.01,
    hourly: { wave_height: [0.6, 0.7] },
  };
  const inlandMarine = {
    latitude: -14.8,
    longitude: -39.0,
    hourly: { wave_height: [0.8, 0.9] },
  };
  const emptyWavesMarine = {
    latitude: -16.28,
    longitude: -39.01,
    hourly: { wave_height: [null, null] },
  };
  const calmZeroWavesMarine = {
    latitude: -16.278 + 24.5 * degPerKm,
    longitude: -39.025,
    hourly: { wave_height: [null, 0.0, null] },
  };

  // Manual river profile never overridden
  assert.equal(
    evaluateAutoRiver({
      userProfileId: 'river',
      placeId: 'saofrancisco',
      lat: -9.422,
      lon: -40.505,
      marineData: inlandMarine,
    }).autoProfile,
    null,
  );

  // Manual override respected
  assert.equal(
    evaluateAutoRiver({
      userProfileId: 'beach',
      placeId: 'gps',
      lat: -15.79,
      lon: -47.88,
      marineData: inlandMarine,
      manualOverride: true,
    }).autoProfile,
    null,
  );

  // Offline guard (both marine and weather failed)
  assert.equal(
    evaluateAutoRiver({
      userProfileId: 'beach',
      placeId: 'saofrancisco',
      lat: -9.422,
      lon: -40.505,
      marineData: null,
      marineFailed: true,
      weatherFailed: true,
    }).autoProfile,
    null,
  );

  // saofrancisco spot -> reversible river-spot
  const sf = evaluateAutoRiver({
    userProfileId: 'beach',
    placeId: 'saofrancisco',
    lat: -9.422,
    lon: -40.505,
    marineData: null,
  });
  assert.equal(sf.autoProfile, 'river');
  assert.equal(sf.reason, 'river-spot');

  // Inland > 25 km -> inland-distance
  const inland = evaluateAutoRiver({
    userProfileId: 'beach',
    placeId: 'gps',
    lat: -15.79,
    lon: -47.88,
    marineData: inlandMarine,
  });
  assert.equal(inland.autoProfile, 'river');
  assert.equal(inland.reason, 'inland-distance');
  assert.ok(inland.marineGridDistance > 25);
  assert.equal(inland.hasValidWaves, true);

  // Coastal <= 25 km with calm 0.0 m waves -> stays coastal (restores user profile)
  const calmBoundary = evaluateAutoRiver({
    userProfileId: 'beach',
    placeId: 'gps',
    lat: -16.278,
    lon: -39.025,
    marineData: calmZeroWavesMarine,
  });
  assert.equal(calmBoundary.autoProfile, null);
  assert.equal(calmBoundary.hasValidWaves, true);
  assert.ok(calmBoundary.marineGridDistance <= 25);

  // Marine present but all-null waves -> no-waves
  const noWaves = evaluateAutoRiver({
    userProfileId: 'rocks',
    placeId: 'gps',
    lat: -16.278,
    lon: -39.025,
    marineData: emptyWavesMarine,
  });
  assert.equal(noWaves.autoProfile, 'river');
  assert.equal(noWaves.reason, 'no-waves');
  assert.equal(noWaves.hasValidWaves, false);

  // Transient marine failure on coast (marineData null, weather OK) -> do NOT flip to river
  const transientFail = evaluateAutoRiver({
    userProfileId: 'beach',
    placeId: 'gps',
    lat: -16.278,
    lon: -39.025,
    marineData: null,
    marineFailed: true,
    weatherFailed: false,
  });
  assert.equal(transientFail.autoProfile, null);

  // Round-trip return to coast restores autoProfile: null
  const coastalReturn = evaluateAutoRiver({
    userProfileId: 'beach',
    placeId: 'gps',
    lat: -16.278,
    lon: -39.025,
    marineData: coastalMarine,
  });
  assert.equal(coastalReturn.autoProfile, null);
  assert.equal(coastalReturn.reason, null);
}

// acquireGpsPosition
{
  // 1) Missing geo rejects with code: 0
  await assert.rejects(acquireGpsPosition(null), (err) => err.code === 0);
  await assert.rejects(acquireGpsPosition({}), (err) => err.code === 0);

  // 2) Stage 1 fast success & boundary accuracy === 2000 (no Stage 2)
  const calls1 = [];
  const fastGeo = {
    getCurrentPosition(ok, _err, opts) {
      calls1.push(opts);
      queueMicrotask(() => ok({ coords: { latitude: -16.278, longitude: -39.025, accuracy: 45 } }));
    },
  };
  const rFast = await acquireGpsPosition(fastGeo);
  assert.deepEqual(rFast, { lat: -16.278, lon: -39.025, accuracy: 45, stage: 1 });
  assert.equal(rFast.refinedPromise, undefined);
  assert.equal(calls1.length, 1);
  assert.deepEqual(calls1[0], { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });

  const callsBoundary = [];
  const boundaryGeo = {
    getCurrentPosition(ok, _err, opts) {
      callsBoundary.push(opts);
      queueMicrotask(() => ok({ coords: { latitude: -16.278, longitude: -39.025, accuracy: 2000 } }));
    },
  };
  const rBoundary = await acquireGpsPosition(boundaryGeo);
  assert.equal(rBoundary.stage, 1);
  assert.equal(rBoundary.refinedPromise, undefined);
  assert.equal(callsBoundary.length, 1);

  // 3) Stage 1 coarse (> 2000 m) -> immediate resolve + silent Stage 2 refinement success
  const callsCoarse = [];
  const coarseGeo = {
    getCurrentPosition(ok, _err, opts) {
      callsCoarse.push(opts);
      if (!opts.enableHighAccuracy) {
        queueMicrotask(() => ok({ coords: { latitude: -16.28, longitude: -39.03, accuracy: 3500 } }));
      } else {
        setTimeout(() => ok({ coords: { latitude: -16.278, longitude: -39.025, accuracy: 18 } }), 15);
      }
    },
  };
  const rCoarse = await acquireGpsPosition(coarseGeo);
  assert.equal(rCoarse.stage, 1);
  assert.equal(rCoarse.accuracy, 3500);
  assert.ok(rCoarse.refinedPromise instanceof Promise);
  const refined = await rCoarse.refinedPromise;
  assert.deepEqual(refined, { lat: -16.278, lon: -39.025, accuracy: 18, stage: 2 });
  assert.equal(callsCoarse.length, 2);
  assert.deepEqual(callsCoarse[1], { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });

  // 4) Stage 1 coarse + silent Stage 2 failure -> refinedPromise resolves to null (zero unhandled rejection)
  const coarseFailRefineGeo = {
    getCurrentPosition(ok, err, opts) {
      if (!opts.enableHighAccuracy) {
        queueMicrotask(() => ok({ coords: { latitude: -16.28, longitude: -39.03, accuracy: 4000 } }));
      } else {
        queueMicrotask(() => err({ code: 3, message: 'Timeout' }));
      }
    },
  };
  const rCoarseFail = await acquireGpsPosition(coarseFailRefineGeo);
  assert.equal(await rCoarseFail.refinedPromise, null);

  // 5) Stage 1 PERMISSION_DENIED (code === 1) -> rejects immediately WITHOUT Stage 2
  const deniedCalls = [];
  const deniedGeo = {
    getCurrentPosition(_ok, err, opts) {
      deniedCalls.push(opts);
      queueMicrotask(() => err({ code: 1, message: 'Permission denied' }));
    },
  };
  await assert.rejects(acquireGpsPosition(deniedGeo), (err) => err.code === 1);
  assert.equal(deniedCalls.length, 1);

  // 6) Stage 1 TIMEOUT (code === 3) -> falls back to Stage 2 and resolves stage: 2
  const fallbackCalls = [];
  const fallbackGeo = {
    getCurrentPosition(ok, err, opts) {
      fallbackCalls.push(opts);
      if (!opts.enableHighAccuracy) {
        queueMicrotask(() => err({ code: 3, message: 'Timeout' }));
      } else {
        queueMicrotask(() => ok({ coords: { latitude: -16.278, longitude: -39.025, accuracy: 25 } }));
      }
    },
  };
  const rFallback = await acquireGpsPosition(fallbackGeo);
  assert.deepEqual(rFallback, { lat: -16.278, lon: -39.025, accuracy: 25, stage: 2 });
  assert.equal(fallbackCalls.length, 2);

  // 7) Stage 1 unavailable (code === 2) + Stage 2 failure -> rejects with Stage 2 error
  const doubleFailCalls = [];
  const doubleFailGeo = {
    getCurrentPosition(_ok, err, opts) {
      doubleFailCalls.push(opts);
      queueMicrotask(() => err({ code: opts.enableHighAccuracy ? 3 : 2, message: 'Fail' }));
    },
  };
  await assert.rejects(acquireGpsPosition(doubleFailGeo), (err) => err.code === 3);
  assert.equal(doubleFailCalls.length, 2);

  // 8) Concurrency serialization + cleanup after resolve and reject
  let concurrentCalls = 0;
  let releasePending;
  const pendingGeo = {
    getCurrentPosition(ok) {
      concurrentCalls += 1;
      releasePending = () => ok({ coords: { latitude: -16.278, longitude: -39.025, accuracy: 30 } });
    },
  };
  const p1 = acquireGpsPosition(pendingGeo);
  const p2 = acquireGpsPosition(pendingGeo);
  assert.equal(p1, p2);
  assert.equal(concurrentCalls, 1);
  releasePending();
  const [res1, res2] = await Promise.all([p1, p2]);
  assert.deepEqual(res1, res2);

  // Subsequent call after resolve runs fresh
  const p3 = acquireGpsPosition(pendingGeo);
  assert.notEqual(p3, p1);
  assert.equal(concurrentCalls, 2);
  releasePending();
  await p3;

  // Subsequent call after rejection also runs fresh (gpsInFlight cleaned up)
  let rejectCount = 0;
  const rejectThenSucceedGeo = {
    getCurrentPosition(ok, err) {
      rejectCount += 1;
      if (rejectCount === 1) queueMicrotask(() => err({ code: 1, message: 'Denied once' }));
      else queueMicrotask(() => ok({ coords: { latitude: -12.97, longitude: -38.51, accuracy: 50 } }));
    },
  };
  const r1 = acquireGpsPosition(rejectThenSucceedGeo);
  const r2 = acquireGpsPosition(rejectThenSucceedGeo);
  assert.equal(r1, r2);
  await assert.rejects(r1, (err) => err.code === 1);
  const afterReject = await acquireGpsPosition(rejectThenSucceedGeo);
  assert.equal(afterReject.lat, -12.97);
  assert.equal(rejectCount, 2);
}

// ============================================================================
// 5. src/species.js unit tests (biogeography, coastal/river separation, baits)
// ============================================================================
const [speciesMod, aiMod, alertsMod] = await Promise.all([
  loadModule('src/species.js'),
  loadModule('src/ai.js'),
  loadModule('src/alerts.js'),
]);

{
  const { SPECIES_CATALOG, BAITS_CATALOG, classifyBrazilRegion, getSpeciesForContext, getBaitsForContext } = speciesMod;
  assert.equal(SPECIES_CATALOG.length, 18);
  assert.equal(BAITS_CATALOG.length, 10);
  assert.equal(classifyBrazilRegion(-16.278, -39.025), 'nordeste');
  assert.equal(classifyBrazilRegion(-23.95, -46.30), 'sudeste');
  assert.equal(classifyBrazilRegion(-27.59, -48.56), 'sul');
  assert.equal(classifyBrazilRegion(-1.42, -48.49), 'norte');

  const cabraliaPlace = { id: 'gps', name: 'Santa Cruz Cabrália, BA', lat: -16.278, lon: -39.025 };
  const coastalRow = {
    score: 82,
    tide: { name: 'Enchendo', change: 0.12 },
    lighting: 'Luz de transição',
    lunar: 'Janela maior',
    weather: { wind_speed_10m: 10 },
    marine: { wave_height: 0.7, sea_surface_temperature: 26 },
    hazards: [],
  };
  const coastalBeach = getSpeciesForContext({ place: cabraliaPlace, profileId: 'beach', row: coastalRow, forecast: plan, limit: 8 });
  assert.ok(coastalBeach.length >= 4);
  assert.ok(coastalBeach.every((sp) => sp.water !== 'fresh'), 'Never return freshwater species (e.g. Tambaqui) on coastal beach');
  assert.ok(coastalBeach.some((sp) => sp.id === 'robalo'));

  const riverList = getSpeciesForContext({ place: { id: 'saofrancisco', lat: -9.422, lon: -40.505 }, profileId: 'river', row: coastalRow, forecast: plan, limit: 6 });
  assert.ok(riverList.length >= 4);
  assert.ok(riverList.every((sp) => sp.water === 'fresh'), 'Only freshwater species in river profile');
  assert.ok(riverList.some((sp) => sp.id === 'tambaqui' || sp.id === 'tucunare' || sp.id === 'dourado-rio'));

  const robaloBaits = getBaitsForContext({ profileId: 'beach', speciesId: 'robalo', rankedSpecies: coastalBeach, row: coastalRow, limit: 3 });
  assert.equal(robaloBaits.length, 3);
  assert.ok(robaloBaits.every((b) => b.water.includes('salt') || b.water.includes('brackish')));
  assert.equal(robaloBaits[0].id, 'camarao');

  const riverBaits = getBaitsForContext({ profileId: 'river', speciesId: 'tambaqui', rankedSpecies: riverList, row: coastalRow, limit: 3 });
  assert.ok(riverBaits.every((b) => b.water.includes('fresh')));
  assert.equal(riverBaits[0].id, 'massa-milho');
}

// ============================================================================
// 6. src/ai.js unit tests (24h activity, local analysis, NLU chat, Gemini REST)
// ============================================================================
{
  const { DEFAULT_GEMINI_MODEL, build24hActivity, buildLocalAnalysis, quickQuestions, answerLocalQuestion, generateGeminiResponse } = aiMod;
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-helium');

  const activity = build24hActivity(plan, '2026-11-25');
  assert.equal(activity.hours.length, 24);
  assert.ok(activity.peakWindows.length <= 2);

  const mockCtx = {
    place: { name: 'Santa Cruz Cabrália, BA', lat: -16.278, lon: -39.025 },
    profile: profiles.beach,
    row: { score: 82, tide: { name: 'Enchendo', change: 0.1 }, weather: { wind_speed_10m: 8, wind_gusts_10m: 12, precipitation_probability: 10 }, marine: { wave_height: 0.8, wave_period: 6 }, lunar: 'Janela maior', hazards: [] },
    forecast: plan,
    rankedSpecies: speciesMod.getSpeciesForContext({ place: { lat: -16.278, lon: -39.025 }, profileId: 'beach', limit: 4 }),
    targetSpecies: speciesMod.SPECIES_BY_ID.robalo,
    baits: speciesMod.getBaitsForContext({ profileId: 'beach', speciesId: 'robalo', limit: 3 }),
    activity24h: activity,
  };
  const local = buildLocalAnalysis(mockCtx);
  assert.equal(local.source, 'local');
  assert.ok(local.summary.includes('Santa Cruz Cabrália'));
  assert.ok(local.summary.includes('Robalo'));
  assert.ok(quickQuestions(mockCtx).length >= 4);

  const baitReply = answerLocalQuestion('Qual a melhor isca para robalo hoje?', mockCtx);
  assert.equal(baitReply.source, 'local');
  assert.ok(baitReply.text.includes('Camarão'));

  const rigReply = answerLocalQuestion('Qual linha e anzol usar?', mockCtx);
  assert.ok(rigReply.text.includes('Multifilamento'));

  // Missing key -> graceful local fallback
  const noKeyRes = await generateGeminiResponse({ apiKey: '', mode: 'analysis', ctx: mockCtx });
  assert.equal(noKeyRes.source, 'local');
  assert.equal(noKeyRes.fallbackReason, 'no-key');

  // Mocked Gemini v1/interactions success
  let sentUrl = '';
  let sentHeaders = null;
  let sentBody = null;
  const okRes = await generateGeminiResponse({
    apiKey: 'test-key-123',
    model: 'gemini-helium',
    mode: 'chat',
    prompt: 'Como pescar robalo?',
    ctx: mockCtx,
    fetchImpl: async (url, init) => {
      sentUrl = url;
      sentHeaders = init.headers;
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          steps: [
            { type: 'model_output', content: [{ type: 'text', text: 'Foque nas desembocaduras com camarão vivo.' }] },
          ],
        }),
      };
    },
  });
  assert.equal(sentUrl, 'https://generativelanguage.googleapis.com/v1/interactions');
  assert.equal(sentHeaders['x-goog-api-key'], 'test-key-123');
  assert.equal(sentBody.model, 'gemini-helium');
  assert.equal(sentBody.store, false);
  assert.equal(okRes.source, 'gemini');
  assert.ok(okRes.text.includes('desembocaduras'));

  // Mocked Gemini HTTP 429 -> unconditional local fallback
  const failRes = await generateGeminiResponse({
    apiKey: 'test-key-123',
    mode: 'chat',
    prompt: 'Qual a melhor isca?',
    ctx: mockCtx,
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }),
  });
  assert.equal(failRes.source, 'local');
  assert.equal(failRes.fallbackReason, 'http-429');
  assert.ok(failRes.text.includes('Camarão'));
}

// ============================================================================
// 7. src/alerts.js unit tests (hazard summary, badge, MareAndroid bridge)
// ============================================================================
{
  const { buildAlertsSummary, getNativeBridgeStatus, syncNativeNotifications, sendTestNativeNotification } = alertsMod;
  const summary = buildAlertsSummary(plan, {
    place: { id: 'gps', name: 'Santa Cruz Cabrália, BA' },
    profile: profiles.beach,
    settings: { notifyEnabled: true, notifyLeadMin: 60, notifyMinScore: 60 },
    now: Date.parse('2026-11-25T08:00:00Z'),
    zoneOffsetMinutes: -180,
  });
  assert.ok(summary.hazards.length >= 1, 'Detects storm hazard from test plan');
  assert.equal(summary.badgeTone, 'risk');
  assert.ok(summary.badgeCount >= 1);
  assert.ok(summary.nextAlarm);

  // Regular browser no-op when bridge absent
  assert.equal(getNativeBridgeStatus(undefined).supported, false);
  assert.equal(syncNativeNotifications(summary, { notifyEnabled: true }, undefined).reason, 'unsupported');
  assert.equal(sendTestNativeNotification({ name: 'Teste' }, undefined), false);

  // Mocked Android bridge scheduling
  let scheduled = null;
  let cancelledAll = false;
  const mockBridge = {
    isSupported: () => true,
    getSdkVersion: () => 34,
    getNotificationPermission: () => 'granted',
    scheduleWindowAlert: (id, ts, title, body) => { scheduled = { id, ts, title, body }; return true; },
    cancelAllWindowAlerts: () => { cancelledAll = true; },
    testNotification: (title, body) => Boolean(title && body),
  };
  assert.equal(getNativeBridgeStatus(mockBridge).permission, 'granted');
  const syncOk = syncNativeNotifications(summary, { notifyEnabled: true }, mockBridge);
  assert.equal(syncOk.scheduled, true);
  assert.equal(scheduled.id, 1);
  assert.ok(scheduled.title.includes('Maré de Linha'));

  const syncOff = syncNativeNotifications(summary, { notifyEnabled: false }, mockBridge);
  assert.equal(syncOff.scheduled, false);
  assert.equal(cancelledAll, true);
  assert.equal(sendTestNativeNotification({ name: 'Santa Cruz Cabrália, BA' }, mockBridge), true);
}

console.log('Guia, dados, GPS, espécies/iscas, Pesca IA (local + Gemini) e alertas/notificações validados com sucesso.');
