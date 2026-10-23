# Task 3: Station schema, validity, staleness, geo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parse the five OAQ station feeds safely and implement the spec §8 data rules (location, staleness, plausibility, nearest monitor within 25 km, city centroid and city average) in `@airtruth/aqi`.

**Architecture:** Two new pure modules in `packages/aqi`: `station.ts` (zod schemas, `parseFeed`, per-station rules) and `geo.ts` (distance and the station-list queries). Both are clock-injected (`now: Date`) and side-effect free so the app (Tasks 11, 13, 15, 16) and the worker (Tasks 7, 9) share them. Tests run against real records captured from the live feeds on 23 October 2026.

**Tech Stack:** TypeScript 5.9 strict, zod 4.6 (`z.looseObject`, not the deprecated `.passthrough()`), Vitest 5.

**Spec:** `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 3 (interfaces), `docs/superpowers/specs/2026-10-22-airtruth-design.md` §8 (validity rules), issue #4 (acceptance criteria), readiness gap A7 in `docs/tech/2026-10-22-airtruth-production-readiness.md`.

## Audit findings that shaped this plan

Owner decisions, 23 October 2026: changes 4, 5 and 6 below, negatives-not-suspect and `subIndices: {}` for city averages are approved; execution is native (one session, whole-branch review at the end); the Now stale banner moves from 60 to 90 minutes (X1).

Baseline: `main` at `f728618`, `pnpm check` green, 38 tests. Live feeds fetched with the keyless handshake at 18:47 IST, 23 October 2026 (cpcb 624, airview 782, oaq 30, airnet 47, aurassure 21 stations).

1. **The master plan's schema matches reality.** Envelope is `{provider, generated_at, stations}`; every `id` is a string; `last_seen` is always `YYYY-MM-DDTHH:mm:ss+05:30`; numbers are numbers or null. CPCB adds keys the plan does not list (`rf`, `sr`, `nox`), so the loose object is needed.
2. **A7 has a live example.** Aurassure `13505` reports SO2 6277.97 µg/m³. Without the range check it caps the AQI at 500; with it the AQI is 165 (NO2).
3. **(0,0) is real.** OAQ `44130` sits at `lat 0, lon 0`; 25 of 30 OAQ stations have null coordinates.
4. **Stations with no usable reading exist.** 24 of 1,248 fresh, located stations have every pollutant null. The master plan lets `nearestStation` pick them, so Now would say "No reading" while a station 1 km further has data. **Change:** nearest also needs a non-null AQI.
5. **One bad record must not blank a provider.** `FeedSchema` with `stations: z.array(StationSchema)` rejects all 624 CPCB stations if one is malformed. **Change:** `parseFeed` validates each station on its own, drops and counts failures, and throws only on a bad envelope.
6. **Device clock skew.** Phones with clocks a few minutes slow would see a reading that is a few minutes "in the future" as stale, so every station disappears. **Change:** up to 10 minutes ahead counts as age 0; further ahead is `Infinity` (Review Focus 1 of the master plan still holds for real future timestamps).
7. **City strings need light normalising.** CPCB has `"Leh "` with a trailing space. Matching is trimmed and case-insensitive. `"Delhi"` and `"New Delhi"` are distinct cities in the data and stay distinct here (see cross-task finding X5).
8. **CPCB 24 h / 8 h averaging and the 16-hour minimum** (open since Task 2): settled by spec §9. The app computes AQI from the latest reading and says so in About and the explainer. No Task 3 code.

## Global Constraints

- Validity rules (spec §8): drop stations with null lat/lon or both 0; `last_seen` older than 2 hours is stale (never nearest, excluded from centroids); a pollutant value that is null or negative is missing. Nearest = closest valid non-stale station within 25 km.
- A7 plausibility maxima (µg/m³, CO mg/m³): pm25 1000, pm10 2000, no2 1000, so2 2000, co 60, o3 1000, nh3 3000. A value above its maximum is missing and marks the station `suspect`.
- Station identity is the pair `(provider, id)`; ids do not collide across providers today, but no code may rely on that.
- `packages/aqi` stays pure: no I/O, no `Date.now()`; time comes in as `now: Date`. `tsconfig` has `types: []`, so no Node or DOM globals.
- Every commit leaves `pnpm check` green and ends with `Co-Authored-By:` naming the Claude model that wrote it (never copied from earlier commits).
- Branch `feat/aqi-station-geo`; the PR says `Closes #4`.

## Review Focus

1. A device clock 5 minutes behind the feed must not make fresh readings stale; a `last_seen` in 2027 must still be stale. Test in Task 2.
2. A fresh, located station with every pollutant null that is closer than a station with data must not be chosen as nearest. Test in Task 3.
3. One malformed record in a 624-station feed must drop only that record. Test in Task 1.
4. A sensor reporting an impossible value (live: Aurassure SO2 6278) must not drive the AQI to 500. Test in Task 2.
5. A city string with stray whitespace or different case (`"Leh "`, `"delhi"`) must still match its city. Test in Task 3.

---

## File structure

```text
packages/aqi/
  src/station.ts                       schemas, parseFeed, kindOf, location/age/staleness, plausibility, validity
  src/geo.ts                           haversineKm, nearestStation, cityGroups, findCity, cityAverage
  src/index.ts                         + exports from both
  test/fixtures/live-2026-10-23.json   real records from the live feeds (CC BY-NC-SA 4.0, OAQ)
  test/station.test.ts
  test/geo.test.ts
docs/superpowers/plans/2026-10-22-airtruth-1.0.md   Task 3 interfaces and consumers synced (Task 4)
docs/governance/accepted-risks.md                   A7 flatline remainder (Task 4)
```

---

### Task 1: Feed parsing and fixtures

**Files:**
- Create: `packages/aqi/src/station.ts`, `packages/aqi/test/fixtures/live-2026-10-23.json`, `packages/aqi/test/station.test.ts`
- Modify: `packages/aqi/src/index.ts`

**Interfaces:**
- Produces:
  - `const ProviderId = z.enum(['cpcb', 'airview', 'oaq', 'airnet', 'aurassure'])`; `type ProviderId = z.infer<typeof ProviderId>`
  - `const StationSchema = z.looseObject({ id: z.string(), name: z.string(), city: z.string(), lat: z.number().nullable(), lon: z.number().nullable(), provider: ProviderId, type: z.string(), last_seen: z.string(), pm25…wd: z.number().nullable().optional() })` (pollutants `pm25 pm10 no2 so2 co o3 nh3`, plus `temp humid ws wd`)
  - `type Station = z.infer<typeof StationSchema>`
  - `const FeedSchema = z.looseObject({ provider: ProviderId, generated_at: z.string(), stations: z.array(z.unknown()) })` (envelope only)
  - `interface ParsedFeed { provider: ProviderId; generatedAt: string; stations: Station[]; rejected: number }`
  - `function parseFeed(json: unknown): ParsedFeed` — throws `ZodError` on a bad envelope; a station that fails `StationSchema` or whose `provider` differs from the envelope's is dropped and counted in `rejected`
  - `type StationKind = 'reference' | 'sensor'`; `function kindOf(s: Station): StationKind` (`type` containing "reference", case-insensitive → reference)

- [ ] **Step 0: Branch.** `git switch -c feat/aqi-station-geo` from an up-to-date `main`.

- [ ] **Step 1: Write the fixture** `test/fixtures/live-2026-10-23.json` with exactly these records (verbatim from the 23 October capture; do not re-fetch, live values change), then `pnpm prettier --write` it:

```json
{
  "_source": "OAQ live feeds, 2026-10-23 18:47 IST, CC BY-NC-SA 4.0",
  "cpcb": { "provider": "cpcb", "generated_at": "2026-10-23T18:31:12+05:30", "stations": [
    {"id":"103","name":"CRRI Mathura Road, Delhi - IITM","city":"Delhi","lat":28.5512005,"lon":77.2735737,"provider":"cpcb","type":"Reference Station","last_seen":"2026-10-23T17:45:00+05:30","pm25":88.29,"pm10":242.83,"no2":79.09,"so2":null,"co":1.94,"o3":10.28,"temp":null,"humid":null,"ws":null,"wd":null,"rf":null,"sr":null,"nh3":null,"nox":null},
    {"id":"104","name":"Burari Crossing, Delhi - IITM","city":"Delhi","lat":28.7256504,"lon":77.2011573,"provider":"cpcb","type":"Reference Station","last_seen":"2026-10-23T17:45:00+05:30","pm25":91.05,"pm10":209.88,"no2":22.84,"so2":null,"co":0.65,"o3":42.04,"temp":null,"humid":null,"ws":null,"wd":null,"rf":null,"sr":null,"nh3":null,"nox":null},
    {"id":"105","name":"North Campus, DU, Delhi - IITM","city":"Delhi","lat":28.689924,"lon":77.214261,"provider":"cpcb","type":"Reference Station","last_seen":"2026-10-23T17:45:00+05:30","pm25":80.7,"pm10":218.3,"no2":70.65,"so2":null,"co":1.06,"o3":55.22,"temp":null,"humid":null,"ws":null,"wd":null,"rf":null,"sr":null,"nh3":null,"nox":null},
    {"id":"100397","name":"Skara Yokma, Leh - LPCC","city":"Leh ","lat":34.147096,"lon":77.55709,"provider":"cpcb","type":"Reference Station","last_seen":"2026-10-23T17:45:00+05:30","pm25":24.6,"pm10":107.3,"no2":null,"so2":11.89,"co":0.01,"o3":45.66,"temp":10.27,"humid":22.02,"ws":2.01,"wd":210.43,"rf":null,"sr":0,"nh3":null,"nox":null}
  ] },
  "airview": { "provider": "airview", "generated_at": "2026-10-23T18:45:30+05:30", "stations": [
    {"id":"11978","name":"Rama Krishna Puram Sector 3","city":"New Delhi","lat":28.554978976026177,"lon":77.18292390927672,"provider":"airview","type":"Sensor","last_seen":"2026-10-23T18:00:00+05:30","pm25":44.41,"temp":28.16,"humid":60.87}
  ] },
  "oaq": { "provider": "oaq", "generated_at": "2026-10-23T18:45:34+05:30", "stations": [
    {"id":"45428","name":"RZOAJ6AH_LOT2","city":"Regional","lat":null,"lon":null,"provider":"oaq","type":"Sensor","last_seen":"2026-10-14T08:15:00+05:30","pm25":64.368,"pm10":135.176,"temp":25.204,"humid":62.95},
    {"id":"44130","name":"DS Max - Sangam KRPuram - 2","city":"Regional","lat":0,"lon":0,"provider":"oaq","type":"Sensor","last_seen":"2026-10-23T18:15:00+05:30","pm25":25.575,"pm10":53.706,"temp":25.652,"humid":67.215}
  ] },
  "aurassure": { "provider": "aurassure", "generated_at": "2026-10-23T18:45:26+05:30", "stations": [
    {"id":"13505","name":"Singanallur - CCMC","city":"Singanallur","lat":11.000922443345189,"lon":77.03323451802135,"provider":"aurassure","type":"Sensor","last_seen":"2026-10-16T06:30:00+05:30","pm25":9.061,"pm10":19.025,"no2":144.7807,"so2":6277.9654,"temp":23.137,"humid":100}
  ] }
}
```

- [ ] **Step 2: Write the failing tests** in `test/station.test.ts`:

```ts
import live from './fixtures/live-2026-10-23.json';

describe('parseFeed', () => {
  test('parses every real record of each provider', () => {
    for (const p of ['cpcb', 'airview', 'oaq', 'aurassure'] as const) {
      const f = parseFeed(live[p]);
      expect(f.provider).toBe(p);
      expect(f.rejected).toBe(0);
      expect(f.stations).toHaveLength(live[p].stations.length);
    }
  });
  test('keeps keys the schema does not name', () => {
    expect(parseFeed(live.cpcb).stations[0]).toHaveProperty('nox', null);
  });
  test('drops malformed stations, counts them, keeps the rest', () => {
    const bad = [{ ...live.cpcb.stations[0], id: 'bad', lat: '28.5' }, { id: 'x' }];
    const f = parseFeed({ ...live.cpcb, stations: [...live.cpcb.stations, ...bad] });
    expect(f.rejected).toBe(2);
    expect(f.stations.map((s) => s.id)).toEqual(live.cpcb.stations.map((s) => s.id));
  });
  test('drops a station whose provider differs from the envelope', () => {
    const f = parseFeed({ ...live.cpcb, stations: [live.airview.stations[0]] });
    expect(f).toMatchObject({ stations: [], rejected: 1 });
  });
  test('throws on a bad envelope', () => {
    expect(() => parseFeed(null)).toThrow();
    expect(() => parseFeed({ provider: 'nope', generated_at: 'x', stations: [] })).toThrow();
    expect(() => parseFeed({ provider: 'cpcb', generated_at: 'x' })).toThrow();
  });
});

test('kindOf: Reference Station is reference, Sensor is sensor', () => {
  expect(kindOf(parseFeed(live.cpcb).stations[0]!)).toBe('reference');
  expect(kindOf(parseFeed(live.airview).stations[0]!)).toBe('sensor');
});
```

- [ ] **Step 3: Run to verify failure.** `pnpm --filter @airtruth/aqi test station` → FAIL, `parseFeed` not exported.

- [ ] **Step 4: Implement** the Interfaces above in `src/station.ts`; export them from `src/index.ts` (values and types in the existing two-block style).

- [ ] **Step 5: Run.** `pnpm --filter @airtruth/aqi test` → PASS (38 existing + 6 new). `pnpm check` → green.

- [ ] **Step 6: Commit.** `feat(aqi): station and feed schemas with per-record parsing`

---

### Task 2: Validity rules (location, age, staleness, plausibility)

**Files:**
- Modify: `packages/aqi/src/station.ts`, `packages/aqi/src/index.ts`, `packages/aqi/test/station.test.ts`

**Interfaces:**
- Consumes: `Station`, `parseFeed` (Task 1); `Concentrations`, `computeAqi`, `POLLUTANTS`, `Pollutant` (Task 2 of the master plan, already merged).
- Produces:
  - `const STALE_MINUTES = 120`, `const CLOCK_SKEW_MINUTES = 10`
  - `const PLAUSIBLE_MAX: Readonly<Record<Pollutant, number>>` (values from Global Constraints)
  - `type Located = Station & { lat: number; lon: number }`
  - `function hasLocation(s: Station): s is Located` — a type guard, so callers read `s.lat`/`s.lon` without `!` (ESLint forbids non-null assertions in `src`); false for null, both 0, non-finite, `|lat| > 90` or `|lon| > 180`
  - `function ageMinutes(s: Station, now: Date): number | null` — fractional minutes, unrounded; `null` when `last_seen` does not end in `Z` or `±HH:MM` (a timestamp without an offset is read as local time, so the same string differs by 5.5 h between the UTC worker and an IST phone) or when `Date.parse` fails; `0` when up to `CLOCK_SKEW_MINUTES` ahead of `now`; `Infinity` when further ahead
  - `function isStale(s: Station, now: Date, maxMinutes = STALE_MINUTES): boolean` — true when age is null, `Infinity`, or `> maxMinutes`
  - `function concentrationsOf(s: Station): Concentrations` — only the seven `POLLUTANTS` keys; omits null, negative, and `> PLAUSIBLE_MAX` values (a value equal to the max is kept)
  - `function validity(s: Station, now: Date): { location: boolean; stale: boolean; suspect: boolean }` — `suspect` is true only when some value exceeded `PLAUSIBLE_MAX` (negatives are ordinary missing data per spec §8, not suspect)
  - `function isValidForNearest(s: Station, now: Date): boolean` — `hasLocation`, not stale, and `computeAqi(concentrationsOf(s)) !== null`

- [ ] **Step 1: Write the failing tests** (append to `test/station.test.ts`):

```ts
const now = new Date('2026-10-23T18:30:00+05:30');
const [crri] = parseFeed(live.cpcb).stations;             // id 103, last_seen 17:45
const at = (over: Partial<Station>): Station => ({ ...crri!, ...over });
const [ucan] = parseFeed(live.aurassure).stations;        // id 13505, so2 6277.97

test('hasLocation: null, (0,0) and out-of-range coordinates are not locations', () => {
  expect(hasLocation(at({ lat: null, lon: null }))).toBe(false);
  expect(hasLocation(parseFeed(live.oaq).stations.find((s) => s.id === '44130')!)).toBe(false);
  expect(hasLocation(at({ lat: 91 }))).toBe(false);
  expect(hasLocation(at({ lon: -181 }))).toBe(false);
  expect(hasLocation(crri!)).toBe(true);
});
test('ageMinutes: 45 for the real record; unparsable or offset-less is null', () => {
  expect(ageMinutes(crri!, now)).toBe(45);
  expect(ageMinutes(at({ last_seen: '2026-10-23T13:00:00Z' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: 'not a date' }), now)).toBeNull();
  expect(ageMinutes(at({ last_seen: '2026-10-23T17:45:00' }), now)).toBeNull();
});
test('ageMinutes tolerates 10 minutes of clock skew, then is Infinity', () => {
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:35:00+05:30' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:40:00+05:30' }), now)).toBe(0);
  expect(ageMinutes(at({ last_seen: '2026-10-23T18:45:00+05:30' }), now)).toBe(Infinity);
});
test('isStale at 120 minutes false, at 121 true; null and future are stale', () => {
  expect(isStale(at({ last_seen: '2026-10-23T16:30:00+05:30' }), now)).toBe(false);
  expect(isStale(at({ last_seen: '2026-10-23T16:29:00+05:30' }), now)).toBe(true);
  expect(isStale(at({ last_seen: 'garbage' }), now)).toBe(true);
  expect(isStale(at({ last_seen: '2027-01-01T00:00:00+05:30' }), now)).toBe(true);
  expect(isStale(crri!, now, 30)).toBe(true);
});
test('concentrationsOf keeps only usable pollutant values', () => {
  expect(concentrationsOf(crri!)).toEqual({ pm25: 88.29, pm10: 242.83, no2: 79.09, co: 1.94, o3: 10.28 });
  expect(concentrationsOf(at({ pm10: -1 })).pm10).toBeUndefined();
  expect(concentrationsOf(at({ pm25: 1000 })).pm25).toBe(1000);
  expect(concentrationsOf(at({ pm25: 1000.1 })).pm25).toBeUndefined();
});
test('the live Aurassure SO2 of 6278 is dropped, marks the station suspect, and the AQI comes from NO2', () => {
  expect(concentrationsOf(ucan!).so2).toBeUndefined();
  expect(validity(ucan!, now).suspect).toBe(true);
  expect(computeAqi(concentrationsOf(ucan!))).toMatchObject({ aqi: 165, dominant: 'no2', capped: false });
});
test('concentrationsOf drops pm25 = 1500 as implausible and validity reports suspect', () => {
  expect(concentrationsOf(at({ pm25: 1500 })).pm25).toBeUndefined();
  expect(validity(at({ pm25: 1500 }), now).suspect).toBe(true);
});
test('a negative value is missing but not suspect', () => {
  expect(validity(at({ pm10: -1 }), now)).toEqual({ location: true, stale: false, suspect: false });
});
test('isValidForNearest rejects future, stale, location-less and reading-less stations', () => {
  expect(isValidForNearest(crri!, now)).toBe(true);
  expect(isValidForNearest(at({ last_seen: '2027-01-01T00:00:00+05:30' }), now)).toBe(false);
  expect(isValidForNearest(at({ last_seen: '2026-10-23T16:00:00+05:30' }), now)).toBe(false);
  expect(isValidForNearest(at({ lat: null }), now)).toBe(false);
  expect(isValidForNearest(at({ pm25: null, pm10: null, no2: null, co: null, o3: null }), now)).toBe(false);
});
```

- [ ] **Step 2: Run to verify failure.** `pnpm --filter @airtruth/aqi test station` → FAIL on the new tests only.

- [ ] **Step 3: Implement** the Interfaces in `src/station.ts`; export from `src/index.ts`. Keep the "drop above max" decision in one private helper used by both `concentrationsOf` and `validity`.

- [ ] **Step 4: Run.** `pnpm --filter @airtruth/aqi test` → PASS. `pnpm check` → green.

- [ ] **Step 5: Commit.** `feat(aqi): station validity, staleness and A7 plausibility ranges`

---

### Task 3: Geo queries (distance, nearest, city centroid, city average)

> **Superseded API.** This task records the original build. The PR #53 reviews changed its interfaces: `cityCentroid` became `cityGroups` + `findCity`, `cityAverage` takes a `CityGroup`, `nearestStation` takes `{ maxKm, accept }` and returns a `Located` station. The current interfaces are the master plan's Task 3 block (marked ‡) and `packages/aqi/src/geo.ts`; see "PR #53 review fixes" at the end of this file.

**Files:**
- Create: `packages/aqi/src/geo.ts`, `packages/aqi/test/geo.test.ts`
- Modify: `packages/aqi/src/index.ts`

**Interfaces:**
- Consumes: `Station`, `parseFeed`, `hasLocation`, `isStale`, `isValidForNearest`, `concentrationsOf` (Tasks 1–2); `computeAqi`, `bandFor`, `AqiResult`.
- Produces:
  - `interface LatLon { lat: number; lon: number }`
  - `const NEAREST_MAX_KM = 25`
  - `function haversineKm(a: LatLon, b: LatLon): number` — mean Earth radius 6371.0088 km
  - `interface Nearest { station: Station; distanceKm: number }`
  - `function nearestStation(stations: readonly Station[], at: LatLon, now: Date, maxKm = NEAREST_MAX_KM): Nearest | null` — candidates pass `isValidForNearest`; `distanceKm <= maxKm`; on equal distance the earlier station in input order wins
  - `function cityCentroid(stations: readonly Station[], city: string, now: Date): LatLon | null` — mean of stations with `hasLocation` and not stale whose city matches (trimmed, case-insensitive)
  - `interface CityAverage { aqi: AqiResult; count: number; min: number; max: number }`
  - `function cityAverage(stations: readonly Station[], city: string, now: Date): CityAverage | null` — over matching located, non-stale stations with non-null `computeAqi(concentrationsOf(s))`. `aqi.aqi` = rounded mean; `band = bandFor(aqi.aqi)`; `dominant` from the station with the highest AQI (first on ties); `complete` true only when every averaged station is complete; `capped` true only when the mean is 500 and some station was capped; `subIndices: {}` (a mean of stations has no per-pollutant breakdown). `null` when no station qualifies.

- [ ] **Step 1: Write the failing tests** in `test/geo.test.ts`:

```ts
const now = new Date('2026-10-23T18:30:00+05:30');
const cpcb = parseFeed(live.cpcb).stations;
const [crri, burari, northCampus] = cpcb;                 // 103, 104, 105, all city 'Delhi'
const [rkPuram] = parseFeed(live.airview).stations;       // 11978, 8.86 km from 103
const atCrri = { lat: 28.5512005, lon: 77.2735737 };
const stale = (s: Station): Station => ({ ...s, last_seen: '2026-10-23T15:00:00+05:30' });

test('haversine Delhi to Bengaluru is 1740 km (±10), zero to itself, symmetric', () => {
  const del = { lat: 28.6139, lon: 77.209 }, blr = { lat: 12.9716, lon: 77.5946 };
  expect(Math.abs(haversineKm(del, blr) - 1740)).toBeLessThan(10);
  expect(haversineKm(del, del)).toBe(0);
  expect(haversineKm(blr, del)).toBeCloseTo(haversineKm(del, blr), 9);
});
test('nearestStation picks the closest valid station and reports distance', () => {
  const n = nearestStation([burari!, northCampus!, rkPuram!, crri!], atCrri, now);
  expect(n?.station.id).toBe('103');
  expect(n?.distanceKm).toBeCloseTo(0, 6);
});
test('nearestStation ignores stale and location-less stations even if closer', () => {
  expect(nearestStation([stale(crri!), rkPuram!], atCrri, now)).toMatchObject({ station: { id: '11978' } });
  expect(nearestStation([{ ...crri!, lat: null, lon: null }, northCampus!], atCrri, now)?.station.id).toBe('105');
  expect(nearestStation([rkPuram!], atCrri, now)?.distanceKm).toBeCloseTo(8.86, 1);
});
test('nearestStation skips a closer station with no reading', () => {
  const empty = { ...crri!, pm25: null, pm10: null, no2: null, co: null, o3: null };
  expect(nearestStation([empty, rkPuram!], atCrri, now)?.station.id).toBe('11978');
});
test('nearestStation returns null when the nearest valid station is 26 km away', () => {
  const north = { lat: 28.7256504 + 0.234, lon: 77.2011573 };   // 26.02 km north of 104
  expect(nearestStation([burari!], north, now)).toBeNull();
  expect(nearestStation([burari!], north, now, 30)?.distanceKm).toBeCloseTo(26.02, 1);
  expect(nearestStation([], atCrri, now)).toBeNull();
});
test('nearestStation keeps input order on equal distance', () => {
  expect(nearestStation([northCampus!, { ...northCampus!, id: 'twin' }], atCrri, now)?.station.id).toBe('105');
});
test('cityCentroid is the mean of valid stations only, with forgiving city matching', () => {
  const c = cityCentroid(cpcb, 'Delhi', now)!;
  expect(c.lat).toBeCloseTo(28.6555916, 6);
  expect(c.lon).toBeCloseTo(77.229664, 6);
  const noCrri = cityCentroid([stale(crri!), burari!, northCampus!], ' delhi ', now)!;
  expect(noCrri.lat).toBeCloseTo(28.7077872, 6);
  expect(cityCentroid(cpcb, 'Leh', now)).not.toBeNull();     // feed says "Leh "
  expect(cityCentroid(cpcb, 'Atlantis', now)).toBeNull();
  expect(cityCentroid(cpcb.map(stale), 'Delhi', now)).toBeNull();
});
test('cityAverage returns mean AQI, count, min, max; null for unknown city', () => {
  expect(cityAverage(cpcb, 'Delhi', now)).toEqual({
    aqi: { aqi: 192, band: 'moderate', dominant: 'pm25', capped: false, complete: true, subIndices: {} },
    count: 3, min: 179, max: 201,
  });
  expect(cityAverage(cpcb, 'Atlantis', now)).toBeNull();
});
test('cityAverage is incomplete when any averaged station is', () => {
  const r = cityAverage([...cpcb, { ...rkPuram!, city: 'Delhi' }], 'Delhi', now)!;
  expect(r).toMatchObject({ count: 4, min: 74, max: 201, aqi: { aqi: 162, complete: false } });
});
test('cityAverage is capped only when the mean is 500 and a station was capped', () => {
  const hot = { ...crri!, pm25: 900 };
  expect(cityAverage([hot, { ...hot, id: 'h2' }], 'Delhi', now)?.aqi).toMatchObject({ aqi: 500, capped: true });
  expect(cityAverage([hot, burari!], 'Delhi', now)?.aqi.capped).toBe(false);
});
```

  Expected values were computed with the merged `computeAqi` on the fixture records: 103 → 195 (pm10), 104 → 201 (pm25, poor), 105 → 179 (pm10), 11978 → 74 (incomplete).

- [ ] **Step 2: Run to verify failure.** `pnpm --filter @airtruth/aqi test geo` → FAIL, module not found.

- [ ] **Step 3: Implement** the Interfaces in `src/geo.ts`; export from `src/index.ts`. Use one private `sameCity(a, b)` (trim + `toLowerCase`) for both city functions. In `nearestStation`, check in this order per station: `hasLocation` → distance → skip if `> maxKm` or `>= best` → only then `isValidForNearest`. Validity runs `computeAqi`, and checking it first costs 2.7 ms per call over the 1,504 live stations against 0.14 ms this way (measured); the Task 9 scheduler calls this once per saved place per cron run.

- [ ] **Step 4: Run.** `pnpm --filter @airtruth/aqi test` → PASS. `pnpm check` → green.

- [ ] **Step 5: Commit.** `feat(aqi): nearest monitor, city centroid and city average`

---

### Task 4: Sync the master plan, record the A7 remainder, open the PR

**Files:**
- Modify: `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/specs/2026-10-22-airtruth-design.md` (§7.1 banner only), `docs/governance/accepted-risks.md`

- [ ] **Step 1: Master plan.** Replace the Task 3 Interfaces block with the Produces lists of Tasks 1–3 here (adds `parseFeed`, `ParsedFeed`, `STALE_MINUTES`, `CLOCK_SKEW_MINUTES`, `PLAUSIBLE_MAX`, `LatLon`, `NEAREST_MAX_KM`, `CityAverage`; `FeedSchema` becomes envelope-only; `isValidForNearest` needs a reading; `ageMinutes` skew rule). In Task 7 and Task 11 "Consumes", replace `FeedSchema`/`StationSchema` with `parseFeed`. The worker logs `rejected > 0` as one JSON line with `event: "feed_rejected_stations"`, `provider` and `rejected`; the app ignores the count in 1.0 (no analytics). Record the X1 decision: Global Constraints "Stale banner on Now at 60 minutes" → 90 minutes, and Task 13's `stale` is `ageMinutes > 90`; in the design spec §7.1 change "older than 60 minutes" to 90 with "(owner decision, 23 October: CPCB publishes about an hour behind)". Tick Task 3's steps.

- [ ] **Step 2: Accepted risks.** Add a row: Id `A7`; open: flatline detection (same value for 6 h → suspect); why: needs history the pure package does not have; revisit: issue #35, 1.1. Run `pnpm format` (the table is Prettier-aligned).

- [ ] **Step 3: Gate.** `pnpm check` → green; 63 tests (38 + 15 station + 10 geo) at the time; 83 after the PR #53 review fixes (38 + 22 station + 23 geo).

- [ ] **Step 4: Commit and PR.** Commit `docs: sync Task 3 interfaces and record A7 flatline remainder` (commitlint's `scope-enum` has no `plan` scope). Push, open the PR titled `feat(aqi): station schema, validity rules, nearest and city helpers`, body `Closes #4`, the audit findings above, and the cross-task findings below. Wait for CI green. Squash-merge so `main` gets the single commit message issue #4's definition of done names (the PR title).

---

## Cross-task findings (not Task 3 code; for the owner to route)

- **X1 — Stale banner fires on most CPCB readings (Task 13/14).** At 18:49 IST every fresh CPCB station was 65 minutes old; CPCB publishes about an hour behind. The 60-minute "Last reading 1 h ago" banner (spec §7.1) would show nearly always for reference stations. Suggest 90 minutes, or per-provider expected lag. Owner decision before Task 13.
- **X2 — `meta/providers.json` lists only cpcb, airnet, aurassure (Task 21, attribution).** Google AirView+ and OAQ Bengaluru have no attribution string in the live endpoint, so the bundled fallback must carry them and must merge with, not be replaced by, the live list.
- **X3 — Sensors report PM2.5 only (Task 14 copy).** All 782 AirView stations lack the three pollutants CPCB requires, so `complete` is false for them and for any city average that includes one. "Partial" labelling will be common in metros; the copy should be calm.
- **X4 — OAQ Bengaluru is mostly unusable today.** 25/30 stations have no coordinates and 26/30 are stale; expect it to contribute little. Worth mentioning in the OAQ email (#50).
- **X6 — Same-name cities (Task 15 search, city places).** Found in the final review and confirmed on live data: "Aurangabad" stations span 1,086 km (Maharashtra and Bihar); "Kolaghat" spans 169 km and "Nayagarh" 196 km. Neither the feeds nor `hierarchy.json` carry a state, so `cityCentroid`/`cityAverage` by name alone average them together. Suggested fix in Task 15: group same-name stations into spatial clusters (stations within ~50 km), list each cluster as its own search result, and store a city place with an anchor so the average only uses stations near it. **Done in the PR #53 review** (below): `cityGroups` does the clustering and `findCity` the anchoring; Task 15 still lists each group as its own row.
- **X5 — "Delhi" vs "New Delhi" (Task 15 search).** Both are city strings in the data (CPCB uses both; AirView uses "New Delhi"). Search should surface both; whether to merge them is a product call.

---

## PR #53 review fixes (23 October)

All ten review findings fixed on the branch; checked against all five live feeds (1,504 stations, 0 rejected, 390 city groups built in about 15 ms, only Aurangabad, Kolaghat and Nayagarh split, every group has an average) and by mutation: undoing each fix fails at least one test.

1. The `nearestStation` guard against a NaN radius also rejected `Infinity`; now only `NaN` is refused and `Infinity` means any distance.
2. `haversineKm` clamps `sqrt(h)` to 1. Near-antipodal pairs can round to `h = 1 + 4.4e-16`, where `asin` is NaN and `nearestStation` would accept the station.
3. A city could have a centroid but no average (centroid counted stations with no reading). Both now come from the same `CityGroup`, whose stations are all `isReporting`.
4. An unreadable `last_seen` made a station silently stale and left `rejected` at 0. `StationSchema` now requires `parseTimestamp` to succeed, which reads all ISO 8601 offset forms by hand, so a format change shows up in `feed_rejected_stations`.
5. X6: `cityGroups` splits same-name stations more than `CITY_SPLIT_KM` (50) apart; `findCity` resolves a saved city place by name and saved centroid.
6. `cityAverage.aqi.capped` now needs every station capped (500 capped + 499 rounded to a "500+" mean before); new `maxCapped` marks a capped worst station.
7. The real-record parse test now covers airnet (two live records added to the fixture, captured 21:16 IST).
8. City lookups were O(cities × stations); `cityGroups` is one pass, built once per refresh.
9. `nearestStation` takes `{ maxKm, accept }`, so Task 13's `no_reading` lookup and `useStaleAlternative` reuse it instead of their own scans.
10. `validity()` returns `concentrations`, so a map marker screens once; `isReporting` drops the repeated `hasLocation` check inside `nearestStation`.

Breaking for later tasks (master plan synced, marked ‡): `cityCentroid` removed; `cityAverage(group)`; `nearestStation`'s fourth argument is an options object.

### Second review (Fable 5.1, 23 October)

An independent review on a different model found no correctness bug and judged the PR safe to merge. Its findings, all addressed:

1. Search built from reporting-only groups would drop a city whose monitors are all stale (most of OAQ Bengaluru today). Owner decision: Search covers the hierarchy. `cityGroups` gained an optional `accept` filter (default `isReporting`), and Task 15 adds groups from `cityGroups(stations, now, () => true)` with no reporting counterpart as "No current reading" rows; spec §7.3 says so.
2. `Nearest.station` is now `Located`, so callers read coordinates without a null check.
3. New tests: `findCity` picks the closer of two same-name groups both within 50 km; `cityAverage` breaks a worst-AQI tie by feed order; `parseTimestamp` accepts 29 February 2024, rejects 29 February 2026 and reads a `-05:30` offset. Each was checked by breaking the code it covers.
4. This file's Task 3 block is marked superseded; the file map and test count are current.
5. Master plan Task 13 passes `{ lat: place.lat, lon: place.lon }` to `findCity` after checking the optional fields; Task 15 writes `lat: group.centroid.lat, lon: group.centroid.lon`. Task 13 also notes the long-chain case (a saved centroid can fall more than 50 km from every fragment while middle stations are stale), and Task 15 notes OAQ's "Regional" city name.
