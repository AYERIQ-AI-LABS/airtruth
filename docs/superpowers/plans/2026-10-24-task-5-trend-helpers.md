# Task 5: Trend helpers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the pure trend helpers in `@airtruth/aqi`: a 24-hour cut of a monitor's readings, the lowest-mean window of at least 2 hours, the climb after it, a peak/low/mean summary, and a 3-hour trend arrow.

**Architecture:** One module, `packages/aqi/src/trend.ts`, with no I/O and the clock passed in. An internal `normalize` (drop invalid points, sort by time, merge duplicate timestamps) runs at the start of every public function, so callers can pass points in any order and get the same answer. `recentPoints` adds the time cut that the live feed needs (finding F2). `bestWindow` splits the points into runs at data gaps, then scans every window of each run with prefix sums. With at most about 100 points, that is about 5,000 windows, so there is no need for anything cleverer.

**Tech Stack:** TypeScript 5.9 strict, Vitest, fast-check 4 (already a devDependency). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §7.1 (Now tiles: "trend arrow versus three hours ago"), §7.5 (Trend: "contiguous span of at least two hours with the lowest average, and a sentence about when it climbs"), `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 5 (interfaces), issue #6 (acceptance criteria). Readiness ids: none.

## Probe findings that shaped this plan

Baseline: `main` at `e668dea`, 175 tests green. Branch `feat/aqi-trend`, worktree `.claude/worktrees/aqi-trend`.

On 24 October a keyless probe fetched `last24h.json` for 30 stations, 6 from each of the five providers:

1. **F1: readings sit on a 15-minute grid.** Of 2,735 gaps between adjacent rows, 2,662 (97%) are exactly 15 minutes and 2,709 are 60 minutes or less. So `minPoints = 8` does mean 2 hours, as the master plan assumed. A single missed reading (a 30-minute gap) is common: 9 of 570 gaps for CPCB, 20 of 570 for Airnet.
2. **F2: `last24h.json` is the last 96 readings, not the last 24 hours.** Aurassure 14151 spans 1,059 hours, CPCB 5265 spans 81 hours, and some stations' newest row is 218 days old. Gaps of hours or days sit inside the file. If the helpers run on the raw file, the Trend tab shows months-old air as "today".
3. **F3: the shape.** It is `{ meta: { id, name, city, columns: string[], parameters }, data: Array<[timestamp_ist, ...(number | null)]> }`. `columns[0]` is `timestamp_ist`, an ISO string with `+05:30`. The other columns vary by provider (CPCB has 14, Airview 3), and rows are already in ascending order. Some stations have PM2.5 null in every row. Parsing is Task 11's job (`Last24hSchema`); this task only receives `Point[]`.
4. **F4: CPCB publishes about an hour behind.** The newest row was 0.7–1.2 hours old at probe time. If the arrow measured from `now - 3h`, it would compare readings only 2 hours apart.

## Decisions (owner confirmed D1–D9 on 24 October 2026, then revised D9 and added D10 after the PR #56 review; execution: native)

| #   | Question                                     | Recommended                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Which readings count as "the last 24 hours"? | `recentPoints(points, now, hours = 24)` keeps points with `now - 24h < t <= now + CLOCK_SKEW_MINUTES` (the existing 10-minute skew from `station.ts`). The app passes `useLast24h` data through it before calling any other helper (F2). Two points with the same timestamp merge into the one with the higher AQI. That rule does not depend on input order, and it errs toward warning.                                                          |
| D2  | When does a data gap break a window?         | When adjacent points are more than `RUN_GAP_MINUTES = 30` apart. One missed reading is tolerated (F1). A longer gap is a data outage, and the best window never bridges one.                                                                                                                                                                                                                                                                         |
| D3  | Tie-break between windows of equal mean      | Prefer the longest, then the earliest. A flat dip returns the whole dip (13:00–16:00 in the issue's fixture), and refreshing with the same data always returns the same window. Means are compared by cross-multiplying `sum × length`, so integer AQIs tie exactly.                                                                                                                                                                                  |
| D4  | Window `start` and `end`                     | The first and last points' `t`. The feed says nothing about whether a timestamp opens or closes its 15-minute interval, so the window covers exactly the readings in it.                                                                                                                                                                                                                                                                              |
| D5  | Fractional means                             | `meanAqi = Math.round(mean)` and `band = bandFor(meanAqi)`, so the card can never say "100, Moderate". `summarize().mean` is rounded the same way.                                                                                                                                                                                                                                                                                                    |
| D6  | What does `trendArrow` compare?              | The latest point against the point nearest `latest.t - hours`, not `now - hours` (F4). It returns `null` when the latest point is more than `STALE_MINUTES` (120) before `now`, or when no point lies within `TREND_MATCH_MINUTES = 30` of the reference time. The thresholds are inclusive: worse when `latest >= 1.1 × base`, better when `latest <= 0.9 × base`. Equal values are `steady`, including a base of 0; a base of 0 with any rise is `worse`. |
| D7  | `climbAfter` signature and reach             | It takes `window: { end: Date; band: Band }`, because the window's band is needed. The master plan had `{ end: Date }`, and `bestWindow`'s result already satisfies the new shape. It returns the first point after `end` whose band ranks above the window's band, scanning only up to the first gap over `RUN_GAP_MINUTES`. It returns `null` if no climb comes before that gap, so the card never says "it climbs after X" across an outage.         |
| D8  | `summarize` ties                             | The earliest peak and the earliest low.                                                                                                                                                                                                                                                                                                                                                                                                              |
| D9 | Window length | **Owner chose the grow rule (24 October).** Taken literally, the lowest mean of at least 8 points almost always returns exactly 8 points on noisy data. So after finding that core window, `bestWindow` grows it outward, within its run, while each neighbouring reading has the same band as the core window (`bandFor(Math.round(coreMean))`). It then reports the grown window's rounded mean, which stays in that band. This gives the mockup's "1 pm to 4 pm, when it dipped to Moderate". |

**Revised after the PR #56 review (owner, 24 October 2026).** These supersede D1, D9 and the per-function `normalize` described above and in the task steps below:

- **D9, same or better band** (_superseded on 26 October by the revision below: the window no longer grows through the whole band, and the band it reports can differ from the core's_). The core grows while each neighbour's band is the core's band _or a better one_ (`bandIndex(bandFor(p.aqi)) <= bandIndex(coreBand)`). The old rule stopped at a cleaner reading, so the window could end just before cleaner air, and `climbAfter` skipped past it. The reported band does not change: the core has the lowest mean, so growing never lowers the mean, and no added reading is above the band's top.
  - **Revised by the owner, 26 October (Task 17 device check).** On a real Greater Noida day every reading from 7:45 pm to 2 pm was 101–200, so growing through the whole band made the window 18 hours: "7:45 pm to 2 pm, when it dipped to Moderate. Plan outdoor time for the evening." The rule is now: keep the lowest-mean core, and grow outward only while each neighbouring reading is no worse (AQI ≤) than the core's own worst (max) reading. The band named is the band of the grown window's mean. `climbAfter` is unchanged; with the shorter window it still names the first reading out of the window's band, which on that day is the return to Poor. Tests: the steady-Moderate regression day, a same-band growth case, and a property that every reading in the window is ≤ the core's max and the readings just outside are worse (`packages/aqi/test/trendGrowth.test.ts`); the old-rule tests are restated in commit `7fb68bc`.
  - **Climb within 3 hours (owner, 26 October, Task 17 review 2).** With the window kept to its dip, `climbAfter` could name the first worse-band reading 9.5 hours later ("3 am to 4:45 am … It climbs sharply after 2:15 pm") although the air had worsened within the band from 5 am. A climb is now reported only when it comes within `CLIMB_WITHIN_MINUTES` (180, inclusive, exported) of the window's end; otherwise `climbAfter` returns null and the sentence is dropped. Tests: `packages/aqi/test/trendClimb.test.ts` (exactly 3 hours shows, 3 h 15 drops) and the Greater Noida day, whose climb is now null (commit `4abd8c7`).
- **D10, `trendDay(points, now)`.** This one public call cuts with `recentPoints` once and returns `{ points, window, climb, summary }`, so the package enforces "old air is never today's" instead of every caller having to remember to. `bestWindow`, `climbAfter` and `summarize` are no longer exported from `src/index.ts`. They take `recentPoints` output and do not normalise again, so the points are sorted once, and `bestWindow` only ever sees about 96 points.
- **D1/D6, raw points into `trendArrow`.** `trendArrow` drops readings more than `CLOCK_SKEW_MINUTES` ahead of `now`, the same rule as `recentPoints`, so a future-dated row can no longer pose as the latest reading. Task 14 passes it raw points. `recentPoints` and `trendArrow` throw `RangeError` for a non-finite or non-positive `hours`.

Out of scope, noted for Task 17: the spec calls the card "Best window today", but the data is a rolling 24 hours, so in the morning the window may be yesterday afternoon. The card copy should name the day when `start` is not today. That is Task 17's copy decision.

## Global Constraints

- `src/` and `test/` stay pure (`lib: ES2022`, `types: []`): no `Date.now()`, timers, `structuredClone` or other platform APIs. The clock arrives as `now: Date`.
- Every public function accepts points in any order and with junk in them: an invalid `Date`, `NaN`, a negative AQI or a duplicate timestamp. None of them throws on such input, none mutates its input array, and none changes its result when the input is shuffled.
- Everything public is exported from `src/index.ts`. Consumers never import deep paths.
- TDD per CLAUDE.md: each task first adds stubs that return the wrong value, so the new tests fail on an assertion, never on an import error.
- Every commit leaves `pnpm check` green and ends with `Co-Authored-By:` naming the Claude model that wrote it. Never copy the trailer from an earlier commit. On Windows, pass the message as a PowerShell `@'…'@` here-string (CLAUDE.local.md).
- Test timestamps are written with an explicit `+05:30`. CI runs in UTC, so a bare `'13:00'` would be wrong there.
- The PR title is `feat(aqi): best window, summary and trend arrow` (the issue #6 commit name), and the body says `Closes #6`.

## Review Focus

1. A station whose file holds only weeks-old readings (Aurassure 14764: newest row 218 days old) must give empty or null results from the composed calls `bestWindow(recentPoints(pts, now))`, `summarize(…)` and `trendArrow(recentPoints(pts, now), now)`. Old air must never appear as today's. On raw points `bestWindow` has no clock and legitimately returns a window; only the composition protects the user. Test in Task 3. (Since D10, the public `trendDay` and `trendArrow` make that composition themselves, and the test also feeds them the raw points.)
2. A 3-hour outage in the middle of the day must not produce a "best window" that spans it, or a "climbs after" time on the far side of it. Tests in Task 2.
3. CPCB publishes an hour late, so with `now` at 13:00 and the latest reading at 12:00, the arrow must compare 12:00 with 09:00, not with 10:00. Test in Task 3.
4. A mean that rounds onto a band edge (100.375) must report `meanAqi: 100` and `band: 'satisfactory'`, never a number and band that disagree. Test in Task 2.
5. Pull-to-refresh with the same data, or the same data in a different order, must return the same result, even when the dip is flat and many windows tie or two readings share a timestamp. Tests: the D3 tie-break in Task 2, the D1 merge in Task 1, and shuffle-invariance properties in Tasks 1–3.

---

## File structure

```text
packages/aqi/
  src/trend.ts               Point, BestWindow, TrendSummary, TrendDay, RUN_GAP_MINUTES,
                             TREND_MATCH_MINUTES, recentPoints, trendDay, trendArrow, plus the
                             internal bestWindow, climbAfter, summarize (D10)
  src/index.ts               + trend exports, without the three internals (header comment
                             unchanged: it already lists trend)
  test/trend.test.ts         example tests (fixtures below)
  test/trend.property.test.ts  fast-check invariants
docs/superpowers/plans/2026-10-22-airtruth-1.0.md   Tasks 5, 11, 14, 17 synced
docs/superpowers/specs/2026-10-22-airtruth-design.md  §7.1 arrow reference, §8 last24h rule
docs/tech/2026-10-22-airtruth-1.0-technology.md       last24h row, best-window rule
```

**Test fixtures** (top of `trend.test.ts`):

```ts
const at = (hhmm: string, date = '2026-10-23') => new Date(`${date}T${hhmm}:00+05:30`);
const pt = (hhmm: string, aqi: number, date?: string): Point => ({ t: at(hhmm, date), aqi });
// 96 points, 00:00..23:45 IST on `date`, every value `base` unless overridden by `{ 'HH:MM': aqi }`.
function day(base: number, overrides: Record<string, number> = {}, date = '2026-10-23'): Point[];
// `{ 'HH:MM': aqi }` for every 15-minute slot from `from` to `to`, inclusive.
function dip(aqi: number, from: string, to: string): Record<string, number>;
// A copy that shares nothing with the input (structuredClone is not in lib ES2022).
const snapshot = (pts: Point[]) => pts.map((p) => ({ t: new Date(p.t.getTime()), aqi: p.aqi }));
```

In `trend.property.test.ts`, a shuffle is `fc.shuffledSubarray(arr, { minLength: arr.length, maxLength: arr.length })`. A plain `shuffledSubarray` yields subsets.

---

### Task 1: `Point`, normalisation and `recentPoints`

**Files:**

- Create: `packages/aqi/src/trend.ts`
- Test: `packages/aqi/test/trend.test.ts`, `packages/aqi/test/trend.property.test.ts`

**Interfaces:**

- Consumes: `CLOCK_SKEW_MINUTES` from `./station`.
- Produces:
  - `type Point = { t: Date; aqi: number }`
  - `function recentPoints(points: readonly Point[], now: Date, hours = 24): Point[]`: a new array, sorted ascending, with unique timestamps (equal timestamps merge into the higher AQI, D1), containing only valid points with `now - hours < t <= now + CLOCK_SKEW_MINUTES`.
  - Internal (not exported): `normalize(points: readonly Point[]): Point[]`. It drops any point whose `t` is invalid or whose `aqi` is non-finite or below 0, then sorts and merges as above. Tasks 2 and 3 call it first.

- [ ] **Step 1: Write the failing tests**

All Task 1 fixtures pass `'2026-10-24'` explicitly unless they mean yesterday. With the default date, 09:00 is exactly 24 hours before `now` and is cut.

```ts
const now = at('09:00', '2026-10-24');
const today = '2026-10-24';
test('recentPoints keeps the last 24 hours, sorted', () => {
  const pts = [pt('08:45', 120, today), pt('09:15', 100), pt('09:00', 90)];
  expect(recentPoints(pts, now).map((x) => x.aqi)).toEqual([100, 120]); // 09:00 yesterday is exactly 24 h old: out
});
test('recentPoints drops months-old readings (F2)', () => {
  expect(recentPoints(day(150, {}, '2026-03-20'), now)).toEqual([]);
});
test('recentPoints allows 10 minutes of clock skew, not 11', ...); // pt('09:10', 1, today) kept; pt('09:11', 1, today) dropped
test('recentPoints drops NaN, negative and invalid-date points', ...); // aqi NaN / -1 / Infinity, t new Date('x'); one valid today point survives
test('recentPoints merges equal timestamps into the higher AQI, in any order', () => {
  expect(recentPoints([pt('08:00', 100, today), pt('08:00', 140, today)], now)).toEqual([pt('08:00', 140, today)]);
  expect(recentPoints([pt('08:00', 140, today), pt('08:00', 100, today)], now)).toEqual([pt('08:00', 140, today)]);
});
test('recentPoints does not mutate its input', () => {
  const pts = [pt('08:45', 120, today), pt('08:00', 90, today)];
  const before = snapshot(pts);
  recentPoints(pts, now);
  expect(pts).toEqual(before);
});
```

Property in `trend.property.test.ts`: for any array of points (`fc.date` within ±3 days of `now`, which also yields invalid dates, and `fc.integer({ min: 0, max: 500 })`), the output is strictly ascending in `t`, every `t` is inside the bounds, and a shuffled copy gives a deep-equal output.

- [ ] **Step 2: Add stubs**

Create `src/trend.ts` exporting `type Point` and `recentPoints` that returns `[]`.

- [ ] **Step 3: Run to verify failure**

Run: `pnpm --filter @airtruth/aqi exec vitest run test/trend`
Expected: the "keeps the last 24 hours", skew, junk, merge and property tests fail on assertions. The months-old and no-mutation tests pass against the stub, which is fine because they guard later regressions.

- [ ] **Step 4: Implement `normalize` and `recentPoints` in `src/trend.ts`**

`normalize` copies the input before sorting by `t.getTime()`. For each run of equal times it keeps a point with the highest `aqi`. The points in such a run have the same `t` value, so which one is kept makes no visible difference.

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @airtruth/aqi test`
Expected: PASS, 175 plus the new tests.

- [ ] **Step 6: Commit**

```powershell
git add packages/aqi/src/trend.ts packages/aqi/test/trend.test.ts packages/aqi/test/trend.property.test.ts
git commit -m @'
feat(aqi): trend point normalisation and 24-hour cut

Co-Authored-By: <the Claude model writing this commit> <noreply@anthropic.com>
'@
```

---

### Task 2: `bestWindow` and `climbAfter`

**Files:**

- Modify: `packages/aqi/src/trend.ts`
- Test: `packages/aqi/test/trend.test.ts`, `packages/aqi/test/trend.property.test.ts`

**Interfaces:**

- Consumes: Task 1's `Point` and `normalize`; `bandFor`, `bandIndex` from `./aqi`; `type Band` from `./breakpoints`.
- Produces:
  - `const RUN_GAP_MINUTES = 30`
  - `type BestWindow = { start: Date; end: Date; meanAqi: number; band: Band }`
  - `function bestWindow(points: readonly Point[], minPoints = 8): BestWindow | null`: the lowest-mean window of at least `minPoints` consecutive points with no gap over `RUN_GAP_MINUTES`, where ties go to the longest, then the earliest (D3). That core window is then grown outward within its run while each neighbour is no worse than the core's worst reading (D9, revised 26 October; the first rule grew through the core's band or a better one). It returns `null` when no run reaches `minPoints`, and throws `RangeError` when `minPoints` is not an integer ≥ 1.
  - `function climbAfter(points: readonly Point[], window: { end: Date; band: Band }): Date | null` (D7)

- [ ] **Step 1: Write the failing tests**

```ts
test('bestWindow finds the 13:00–16:00 dip and returns all of it', () => {
  expect(bestWindow(day(300, dip(150, '13:00', '16:00')))) // 13 points
    .toEqual({ start: at('13:00'), end: at('16:00'), meanAqi: 150, band: 'moderate' });
});
test('bestWindow is null with fewer than 8 points', () => { expect(bestWindow(day(100).slice(0, 7))).toBeNull(); });
test('bestWindow takes exactly 8 points when that is all there is', ...); // 8 points -> start = first, end = last
test('a 30-minute gap (one missed reading) does not break a run', ...);  // 9 slots with one removed -> window of 8
test('a 3-hour outage splits the day; the window never spans it', () => {
  // 06:00-17:00 at 300, then delete 12:00-14:45 (a 3-hour hole) and set 10:00-11:45 and 15:00-16:45 to 100.
  // Joined across the hole, 10:00-16:45 would hold 16 points at 100; split, each side has exactly 8.
  expect(bestWindow(pts)).toEqual({ start: at('10:00'), end: at('11:45'), meanAqi: 100, band: 'satisfactory' });
  // equal means and lengths on both sides: the earliest wins
});
test('bestWindow rounds the mean and bands the rounded value', () => {
  // seven points at 100 and one at 103, 15 minutes apart: mean 100.375
  expect(bestWindow(pts)).toMatchObject({ meanAqi: 100, band: 'satisfactory' }); // bandFor(100.375) would be moderate
});
test('bestWindow rejects minPoints 0 and 2.5', ...); // RangeError
test('bestWindow grows the core window while neighbours stay in its band (D9)', () => {
  // core: 13:00-14:45 at 150 (8 points); 12:45 = 190 and 15:00-16:00 = 180 are moderate too; 300 (poor) beyond
  const pts = day(300, { '12:45': 190, ...dip(150, '13:00', '14:45'), ...dip(180, '15:00', '16:00') });
  expect(bestWindow(pts)).toEqual({ start: at('12:45'), end: at('16:00'), meanAqi: 164, band: 'moderate' }); // 2290 / 14 = 163.6
});
test('climbAfter returns the first later point above the window band', () => {
  const pts = day(300, { ...dip(150, '13:00', '16:00'), '16:15': 190, '16:30': 210 }); // 190 is moderate: the window grows to 16:15
  expect(climbAfter(pts, bestWindow(pts)!)).toEqual(at('16:30'));
});
test('climbAfter is null when the window runs to the end of the data', () => {
  const pts = day(300, dip(150, '16:00', '23:45'));
  expect(climbAfter(pts, bestWindow(pts)!)).toBeNull();
});
test('climbAfter does not reach across an outage', () => {
  // day(150, dip(120, '13:00', '16:00')) with 16:15-19:00 deleted and 19:15 onward set to 300
  expect(climbAfter(pts, bestWindow(pts)!)).toBeNull();
});
```

Properties, for any run of 8 to 40 points 15 minutes apart with AQIs from `fc.integer({ min: 0, max: 500 })`:

- **Oracle core:** a naive double loop over every window of at least 8 points picks the argmin by mean (compared by cross-multiplying), then the longest, then the earliest. The result contains that core (`start <= core.start`, `end >= core.end`).
- **Grow rule:** every point in the result but outside the core has `bandFor(aqi) === band`. The points just before `start` and just after `end`, where they exist, do not.
- `band === bandFor(meanAqi)`, and `band` is the core's band (`bandFor(Math.round(coreMean))`).
- A shuffled copy gives a deep-equal result.

- [ ] **Step 2: Add stubs**

Export `RUN_GAP_MINUTES`, `type BestWindow`, a `bestWindow` that returns `null` and a `climbAfter` that returns `null`.

- [ ] **Step 3: Run to verify failure**

Run: `pnpm --filter @airtruth/aqi exec vitest run test/trend`
Expected: the window, rounding, `RangeError`, grow, first-climb and property tests fail on assertions. The null-expecting tests pass against the stub, and the Task 1 tests still pass.

- [ ] **Step 4: Implement `bestWindow` and `climbAfter` in `src/trend.ts`**

Normalise, then split into runs wherever adjacent `t` differ by more than `RUN_GAP_MINUTES`. In each run, build prefix sums and visit every `(i, j)` with `j - i + 1 >= minPoints`, starts ascending. A candidate replaces the best when `sum·bestLen < bestSum·len`, or when that comparison is equal and `len > bestLen`. Nothing else replaces it, so the earliest start wins remaining ties. Then grow the best `(i, j)` within its run: step `i` back while `bandFor(aqi[i - 1])` equals the core band, step `j` forward likewise, and recompute the sum. `climbAfter` normalises, walks forward from the first `t > window.end`, and stops at a gap over `RUN_GAP_MINUTES` (that includes the gap between `window.end` and the first later point). It returns the first `t` with `bandIndex(bandFor(aqi)) > bandIndex(window.band)`, or `null`.

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @airtruth/aqi test`
Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add packages/aqi/src/trend.ts packages/aqi/test/trend.test.ts packages/aqi/test/trend.property.test.ts
git commit -m @'
feat(aqi): best window and the climb after it

Co-Authored-By: <the Claude model writing this commit> <noreply@anthropic.com>
'@
```

---

### Task 3: `summarize`, `trendArrow`, exports and docs sync

**Files:**

- Modify: `packages/aqi/src/trend.ts`, `packages/aqi/src/index.ts`, `docs/superpowers/plans/2026-10-22-airtruth-1.0.md`, `docs/superpowers/specs/2026-10-22-airtruth-design.md`, `docs/tech/2026-10-22-airtruth-1.0-technology.md`
- Test: `packages/aqi/test/trend.test.ts`, `packages/aqi/test/trend.property.test.ts`

**Interfaces:**

- Consumes: Task 1's `normalize` and `recentPoints`, Task 2's `bestWindow`; `STALE_MINUTES` from `./station`.
- Produces:
  - `const TREND_MATCH_MINUTES = 30`
  - `function summarize(points: readonly Point[]): { peak: Point; low: Point; mean: number } | null` (D5, D8). It returns `null` when no valid points remain after normalising.
  - `function trendArrow(points: readonly Point[], now: Date, hours = 3): 'worse' | 'better' | 'steady' | null` (D6)
  - Barrel: `Point`, `BestWindow`, `RUN_GAP_MINUTES`, `TREND_MATCH_MINUTES`, `recentPoints`, `bestWindow`, `climbAfter`, `summarize`, `trendArrow` (superseded by D10: the barrel exports `trendDay`, `TrendDay` and `TrendSummary` instead of `bestWindow`, `climbAfter` and `summarize`)

- [ ] **Step 1: Write the failing tests**

From this task on, `trend.test.ts` and `trend.property.test.ts` import from `'../src'`, so the barrel is tested.

```ts
test('summarize on the mockup day: peak 412 at 07:00, low 186 at 14:00', () => {
  expect(summarize(day(250, { '07:00': 412, '14:00': 186 }))).toEqual({
    peak: { t: at('07:00'), aqi: 412 }, low: { t: at('14:00'), aqi: 186 }, mean: 251, // 24098 / 96 = 251.02
  });
});
test('summarize picks the earliest of equal peaks and lows', ...);
test('summarize is null for no valid points', () => {
  expect(summarize([])).toBeNull();
  expect(summarize([{ t: new Date('x'), aqi: 100 }, pt('09:00', Number.NaN)])).toBeNull();
});

const arrow = (pts: Record<string, number>, nowAt = '12:00') =>
  trendArrow(Object.entries(pts).map(([t, aqi]) => ({ t: at(t), aqi })), at(nowAt));
test('trendArrow worse when 338 vs 300 three hours earlier', () => { expect(arrow({ '09:00': 300, '12:00': 338 })).toBe('worse'); });
test('trendArrow steady within ±10%', () => { expect(arrow({ '09:00': 300, '12:00': 320 })).toBe('steady'); });
test('trendArrow thresholds are inclusive', () => {
  expect(arrow({ '09:00': 300, '12:00': 330 })).toBe('worse');
  expect(arrow({ '09:00': 300, '12:00': 270 })).toBe('better');
});
test('trendArrow anchors on the latest reading, not now (CPCB lag)', () => {
  expect(arrow({ '09:00': 300, '10:00': 338, '12:00': 338 }, '13:00')).toBe('worse'); // 12:00 vs 09:00
});
test('trendArrow null when the latest reading is over 120 minutes old', () => {
  expect(arrow({ '06:00': 300, '09:00': 338 }, '11:01')).toBeNull();
  expect(arrow({ '06:00': 300, '09:00': 338 }, '11:00')).toBe('worse');
});
test('trendArrow null when nothing is within 30 minutes of three hours earlier', () => {
  expect(arrow({ '08:29': 300, '12:00': 338 })).toBeNull();
  expect(arrow({ '08:30': 300, '12:00': 338 })).toBe('worse');
});
test('trendArrow from a base of 0', () => {
  expect(arrow({ '09:00': 0, '12:00': 0 })).toBe('steady');
  expect(arrow({ '09:00': 0, '12:00': 5 })).toBe('worse');
});
test('trendArrow null for no points', ...);
test('months-old data gives nothing once cut to the last 24 hours (Review Focus 1)', () => {
  const old = day(150, dip(100, '13:00', '16:00'), '2026-03-20');
  const now = at('09:00', '2026-10-24');
  const recent = recentPoints(old, now);
  expect(bestWindow(recent)).toBeNull();
  expect(summarize(recent)).toBeNull();
  expect(trendArrow(recent, now)).toBeNull();
  expect(trendArrow(old, now)).toBeNull(); // stale even uncut: newest reading is months before now
});
```

Properties:

- `summarize`: `low.aqi <= mean <= peak.aqi`.
- `trendArrow`: a shuffled copy gives the same result. This holds because D1 merges duplicates without regard to order.

- [ ] **Step 2: Add stubs**

Export `TREND_MATCH_MINUTES`, a `summarize` that returns `null` and a `trendArrow` that returns `null`. Add every Produces name to `src/index.ts`, in a trend block after the geo block. The header comment already lists `trend`, so leave it as it is.

- [ ] **Step 3: Run to verify failure**

Run: `pnpm --filter @airtruth/aqi exec vitest run test/trend`
Expected: the mockup-day, earliest-tie, worse, steady, inclusive, lag, 11:00, 08:30, base-0 and `summarize` property tests fail on assertions. The null-expecting tests pass against the stubs.

- [ ] **Step 4: Implement `summarize` and `trendArrow`**

`trendArrow`: normalise and take the last point. Return `null` if it is more than `STALE_MINUTES` before `now`. Find the point with the smallest `|t - (latest.t - hours)|`; on a tie, take the earlier one. Return `null` if that distance is over `TREND_MATCH_MINUTES`. If `latest === base`, return `steady`. Otherwise compare in integers: `latest * 10 >= base * 11` is worse, `latest * 10 <= base * 9` is better, and anything else is steady.

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @airtruth/aqi test`
Expected: PASS.

- [ ] **Step 6: Sync the docs**

- Master plan Task 5: replace its Interfaces with this plan's Produces lists (`recentPoints`, `BestWindow`, both constants, the new `climbAfter` signature and reach, and the D1/D3/D6 rules) and its test list with this plan's test names. Tick nothing.
- Master plan Task 11, `useLast24h` bullet: record F3's shape (`meta.columns` names each row's fields, `timestamp_ist` first, columns vary by provider), and F2 (up to 96 rows, which may be days or months old).
- Master plan Task 14: the trend tile is fed `trendArrow(recentPoints(points, now), now)`, and it compares the latest reading with the one 3 hours before it, not with 3 hours before now. Task 17: `bestWindow`, `summarize` and `climbAfter` are fed `recentPoints(points, now)`; the `empty` state applies when that is empty; the card copy names the day when `start` is not today (see the note under Decisions). (Superseded by D10: Task 14 passes raw points to `trendArrow(points, now)`, and Task 17 calls `trendDay(points, now)`, which makes the cut itself.)
- Spec §7.1: change "trend arrow versus three hours ago" to "trend arrow: the latest reading versus the reading three hours before it".
- Spec §8, after the `last24h.json` bullet: "The file holds the station's last 96 readings, which can be days old; the app keeps only those from the last 24 hours."
- Technology doc: on the `last24h.json` row, replace "pinned after a live probe" with the probed shape. In the best-window rule, add "a gap over 30 minutes ends a run; ties go to the longest, then the earliest window; 'climbs after' stops at such a gap".
- Spec §7.5 and the technology doc's best-window rule: the window grows from the lowest-mean 2-hour core while neighbouring readings stay in its band (D9).

- [ ] **Step 7: Full gate**

Run: `pnpm check`
Expected: green.

- [ ] **Step 8: Commit, push and open the PR**

```powershell
git add packages/aqi docs
git commit -m @'
feat(aqi): trend summary and arrow; sync plan and spec

Co-Authored-By: <the Claude model writing this commit> <noreply@anthropic.com>
'@
git push -u origin feat/aqi-trend
```

Write the PR body to a file and run `gh pr create --title "feat(aqi): best window, summary and trend arrow" --body-file <file>`. The body says `Closes #6`, lists D1–D9 and F1–F4, and names the readiness ids as none.
