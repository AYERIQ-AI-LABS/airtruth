# Task 4: Health advice content and loader — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship 36 sourced health-advice entries (6 bands × 6 groups) in `@airtruth/aqi`, with a zod schema, a frozen `getAdvice` loader and a `check-advice` CLI that CI runs on every PR.

**Architecture:** Advice is data (`src/advice/en.json`) validated by a strict zod schema (`src/advice/schema.ts`). `src/advice/index.ts` parses the file on the first `getAdvice` call (never at import, so a bad file cannot break the rest of the package), deep-freezes it and serves `getAdvice(band, group)`. A pure `checkAdviceFile(name, data)` turns zod issues into `path: message` lines; a pure `checkAdviceDir` (`scripts/check-advice-dir.ts`, the directory passed in) applies it to every `*.json` in a directory, and a thin Node script (`scripts/check-advice.ts`, run with jiti) wires it to the filesystem and sets the exit code. The verbatim source quotes live next to the data in `src/advice/SOURCES.md`, so the content reviewer can check each entry against them.

**Tech Stack:** TypeScript 5.9 strict, zod 4.6 (`z.strictObject`, and `z.record` with an enum key, which requires every key and rejects unknown ones; verified 23 October), Vitest 5, jiti 2.7 (already in the lockfile through ESLint) to run the TS script without a build step, `@types/node` for the script only.

**Spec:** `docs/superpowers/specs/2026-10-22-airtruth-design.md` §10 (advice content), `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` § Task 4 (interfaces), issue #5 (acceptance criteria), readiness gap G2 in `docs/tech/2026-10-22-airtruth-production-readiness.md` (CODEOWNERS and the PR template already shipped in Task 1b).

## Audit findings that shaped this plan

Baseline: `main` at `5f40679`, 83 tests green. Branch `feat/aqi-advice`, worktree `.claude/worktrees/aqi-advice`.

1. **The primary source is the MoHFW NPCCHH "Health Advisory on Air Pollution" (2024).** URL: `https://ncdc.mohfw.gov.in/uploads/pdf/Air%20Pollution%20advisory%20and%20letter%20by%20Sec%20Health-2024.pdf`. It is a scanned PDF, so text extraction is noisy; the quotes in the Source digest below were read from the rendered pages. The 2023 and 2025 URLs found by search return 404.
2. **The advisory's page 7 table is CPCB's own per-band health advisory.** The advisory says: "a general health advisory related to AQI is issued by CPCB with AQI bulletin as in table below". Its "Possible Health Consequences" column is the `effects` base, cited as `CPCB National AQI + MoHFW air pollution advisory`. CPCB's own `About_AQI.pdf` paraphrases the same text differently, so we use the table, which is a primary document with page numbers.
3. **"Vulnerable population" in the table covers all five non-general groups.** Page 8 lists children (particularly under 5), older people, pregnant women, and people with respiratory, cardiovascular or cerebrovascular illness. So `children`, `asthma_copd`, `elderly`, `heart` and `pregnant` take the "Vulnerable Population" column, and the group-specific additions come from §II (underlying conditions) and Annexure II item 4(g) (children, pregnant women, elderly).
4. **Four acceptance criteria in issue #5 go beyond the source.** The hard rule ("nothing invented; entries stay strictly within the cited wording": spec §10, technology risk table) wins. The owner signed off the decisions below on 23 October 2026 (strict to source), and Task 3 amends the issue to match.
5. **The MoHFW mask guidance applies to short exposures.** The advisory says N95/N99 "may help provided the period of exposure is short". The master plan's "consider N95 for long outdoor exposure" contradicts this, so the wording is "for short trips outside".
6. **Running a `.ts` script needs a runner.** Node 22's type stripping cannot resolve the package's extensionless imports (`'../breakpoints'`). jiti 2.7.0 is already in `pnpm-lock.yaml` (ESLint loads it), and a probe on 23 October ran a TS file that imports `src/index.ts` and a JSON fixture, with the exit code preserved. `@types/node` is not in the repo; it is added for `scripts/` only, and `src`/`test` keep `types: []`.

## Content decisions (owner signed off C1–C4, 23 October 2026; execution: native)

| #   | Issue #5 says                                                                      | Source says                                                                                                                                                                                                    | Recommended                                                                                                              |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| C1  | `heart` `watch_for` mentions "chest pain and palpitations"                         | "breathlessness, cough, chest discomfort or pain, giddiness" (p.15 I.12; Annex II 4f). Palpitations appear nowhere.                                                                                            | Use "chest discomfort or pain, giddiness"; drop palpitations; amend the issue                                            |
| C2  | `asthma_copd` `watch_for` mentions "the rescue inhaler" from Moderate up           | "Keep the prescribed medications readily available" (p.16 §II.5, not tied to a band). The word "inhaler" does not appear.                                                                                      | "Keep your prescribed medicines with you" from Moderate up; amend the issue                                              |
| C3  | Mask: "N95/FFP2"; "consider N95 for long outdoor exposure" at Moderate (sensitive) | "consider use of close fitted N95 or N99 masks" at AQI>200 (Annex II 14); "may help provided the period of exposure is short"; "Paper masks, handkerchiefs, scarves and cloth are not effective" (p.16 §III.1) | "N95 or N99"; Moderate (sensitive groups): "if you choose one, a close-fitting N95 or N99 may help for short trips outside" ("helps" until the PR #55 review, which kept the source's hedge) |
| C4  | Indoors: "open windows" at Good/Satisfactory                                       | The advisory gives indoor measures only for poor to severe days                                                                                                                                                | "No special precautions." at Good, Satisfactory and Moderate                                                             |

If the owner prefers the issue's wording for C1 or C2, the alternative is to add a second source (WHO AQG 2021 has no group-level behavioural advice, so this means a new named source and a schema change). Not planned.

## Source digest (copy into `packages/aqi/src/advice/SOURCES.md` in Task 2)

MoHFW NPCCHH, "Health Advisory on Air Pollution", 2024. Page numbers are the printed page numbers.

**p.7, "Table: AQI levels, Health effects and Certain Protective Health Measures"**

| Band         | Possible Health Consequences                                                                                                                            | General Population                                                                  | Vulnerable Population\*                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Good         | Low risk                                                                                                                                                | No special precautions                                                              | No special precautions                                   |
| Satisfactory | Minor breathing discomfort in vulnerable population\*                                                                                                   | No special precautions                                                              | Do less prolonged or strenuous outdoor physical exertion |
| Moderate     | Breathing or other health related discomfort in vulnerable population\*                                                                                 | Do less prolonged or strenuous outdoor physical exertion                            | Avoid prolonged or strenuous outdoor physical exertion   |
| Poor         | Breathing discomfort in healthy people on prolonged exposure. Breathing or other health related discomfort in vulnerable population\* on short exposure | Avoid outdoor physical exertion                                                     | Avoid outdoor physical activities                        |
| Very Poor    | Respiratory illness in healthy people on prolonged exposure. Pronounced respiratory or other illnesses in vulnerable population\* on short exposure     | Avoid outdoor physical activities, especially during morning and late evening hours | Remain indoors and keep activity levels low              |
| Severe       | Respiratory illness in healthy people on prolonged exposure. Serious respiratory or other illnesses in vulnerable population\* on short exposure        | Avoid outdoor physical activities                                                   | Remain indoors and keep activity levels low              |

**p.8, §6 Vulnerable population:** "Children particularly under 5 years and old age groups"; "Pregnant women: Exposure during pregnancy may have consequences for child in womb"; "Those with pre-existing illnesses of respiratory, cardiovascular and cerebrovascular systems are at higher risk".

**p.15, IEC messages, I. General population (poor to severe AQI days):** 1 "Avoid outdoor morning and late evening walk, run, jog and physical exercise. Do not open external doors and windows during morning and late evening hours, may ventilate if necessary between 12 p.m. to 4 p.m. in afternoon"; 9 "Reschedule outdoor activities as per AQI, and remain indoors on days with poor to severe AQI"; 12 "Consult the nearest doctor in case of breathlessness, giddiness, cough, chest discomfort or pain, irritation in eyes (red or watery)".

**p.16, II. Underlying medical conditions, particularly chronic pulmonary or cardiovascular problems:** 1 "Be more careful to avoid exposure to air pollution"; 2 "Avoid any strenuous activity and stay indoor during higher AQI levels"; 3 "Keep a check on exacerbations of suggestive symptoms"; 4 "Properly follow doctor's instructions on healthcare"; 5 "Keep the prescribed medications readily available"; 6 "Seek immediate medical advice if symptoms worsen".

**p.16, III. Optional choices:** 1 "If you choose to use face mask, the disposable N95 or N99 is useful provided user instructions are followed. These masks may help provided the period of exposure is short. Masks should have proper fitting on users' mouth and nose. … Paper masks, handkerchiefs, scarves and cloth are not effective." 2 "… Avoid using an air purifier that works by generating ozone, as it increases pollution inside rooms."

**p.17–18, Annexure II (social media messages), on days of poor to severe plus air pollution (AQI>200):** 4(c) "avoid opening external doors and windows during morning and late evening hours"; 4(d) "ventilate rooms if necessary between 12 p.m. to 4 p.m. in afternoon"; 4(f) "if person experiences breathlessness, cough, chest discomfort or pain, giddiness, irritation in eyes (red or watery) – consult the nearest doctor immediately"; 4(g) "high risk people like pregnant women, young children and elderly should restrict outdoor movements as far as possible"; 11 "Patients with chronic pulmonary and cardio vascular disease should keep their prescribed medicines readily available while going outdoors"; 13 "… could seek immediate medical advice if symptoms worsen"; 14 "consider use of close fitted N95 or N99 masks"; 15 "use of air purifiers may be beneficial"; 21 "if someone experiences cough, wheezing, chest tightness – level of exertional activity should be decreased or stopped and immediately consult to nearest doctor".

## Global Constraints

- Groups, in this order: `general`, `children`, `asthma_copd`, `elderly`, `heart`, `pregnant`. Bands, in `BANDS` order: `good`, `satisfactory`, `moderate`, `poor`, `very_poor`, `severe`.
- `DISCLAIMER_EN = 'General guidance, not medical advice.'`, and `en.json` `disclaimer` equals it.
- `source` grammar: one or more of `CPCB National AQI`, `MoHFW air pollution advisory`, `WHO AQG 2021`, joined by `+`, with no duplicates, optionally followed by ` (general advice)`. That suffix marks a group entry whose mask, outdoors and indoors repeat the general entry for the band (spec §10: "where guidance is thin … the entry says to follow the general advice").
- Field lengths after trim: `effects` 1–200 characters; `mask`, `outdoors`, `indoors` 1–140 (the card shows each in one or two lines, spec §7); `watch_for` 1–160, so asthma/COPD from Poor fits the full p.15 I.12 list plus wheezing and medicines (PR #55 third review; it may take three lines).
- No entry is worded as a diagnosis or prescription. Paraphrase the Source digest only to shorten it or to address the reader as "you"; never add a claim it does not make.
- `packages/aqi` `src` and `test` stay pure (`types: []`); only `scripts/` sees Node types.
- Every commit leaves `pnpm check` green and ends with `Co-Authored-By:` naming the Claude model that wrote it (never copied from earlier commits).
- The PR title is `feat(aqi): sourced health advice content with schema check` and the PR body says `Closes #5`.

## Review Focus

1. If an edit or a future translation drops one band × group entry, CI must fail and name the path (`entries.severe.heart`). The file must never ship and then crash `getAdvice` on a phone. Test in Task 1.
2. A typo'd key (`asthma`, `Severe`, a stray `notes` field) must be rejected, not silently ignored. Test in Task 1.
3. A source that only contains a valid name (`CPCB blog`, `see CPCB National AQI page`) must be rejected; substring matching would let it through. Test in Task 1.
4. If someone later edits a general entry, the entries marked `(general advice)` must still match it. Test in Task 2.
5. A screen that mutates the advice object it got must not change what other screens show. Test in Task 2.

---

## File structure

```text
packages/aqi/
  src/advice/schema.ts       GROUPS, Group, BAND_KEYS, SOURCE_NAMES, AdviceSchema, AdviceFileSchema, Advice, AdviceFile, checkAdviceFile
  src/advice/en.json         36 entries
  src/advice/SOURCES.md      the Source digest, verbatim, with URL and pages
  src/advice/index.ts        DISCLAIMER_EN, getAdvice
  src/index.ts               + advice exports
  scripts/check-advice-dir.ts  checkAdviceDir: validates every *.json in a dir (no fs)
  scripts/check-advice.ts    CLI: runs checkAdviceDir on src/advice
  scripts/tsconfig.json      types: ["node"] for scripts only
  package.json               check-advice script; jiti, @types/node devDependencies; typecheck covers scripts
  test/advice.schema.test.ts
  test/advice.test.ts
package.json                 check:advice script, added to check
.github/workflows/ci.yml     run check:advice after tests
CONTRIBUTING.md              link the check and SOURCES.md
docs/superpowers/plans/2026-10-22-airtruth-1.0.md   Task 4 synced
docs/superpowers/specs/2026-10-22-airtruth-design.md  §10 source grammar
```

---

### Task 1: Advice schema and file checker

**Files:**

- Create: `packages/aqi/src/advice/schema.ts`
- Test: `packages/aqi/test/advice.schema.test.ts`

**Interfaces:**

- Consumes: `type Band`, `BANDS` from `src/breakpoints.ts`.
- Produces:
  - `const GROUPS = ['general', 'children', 'asthma_copd', 'elderly', 'heart', 'pregnant'] as const`; `type Group = (typeof GROUPS)[number]`
  - `const BAND_KEYS = ['good', 'satisfactory', 'moderate', 'poor', 'very_poor', 'severe'] as const satisfies readonly Band[]`
  - `const SOURCE_NAMES = ['CPCB National AQI', 'MoHFW air pollution advisory', 'WHO AQG 2021'] as const`
  - `const GENERAL_ADVICE_SUFFIX = ' (general advice)'`
  - `const AdviceSchema` (`z.strictObject` with `effects`, `mask`, `outdoors`, `indoors`, `watch_for`, `source`); `type Advice = z.infer<typeof AdviceSchema>`
  - `const AdviceFileSchema = z.strictObject({ language: z.string().regex(/^[a-z]{2,3}$/), disclaimer, entries: z.record(z.enum(BAND_KEYS), z.record(z.enum(GROUPS), AdviceSchema)) })` with a `superRefine` that requires ` (general advice)` on exactly the non-general entries whose mask, outdoors and indoors repeat `general` (the PR #55 review moved this rule from the en.json tests into the schema, so every language file gets it); `type AdviceFile = z.infer<typeof AdviceFileSchema>`
  - `function checkAdviceFile(name: string, data: unknown): string[]` returns `[]` when valid; otherwise one line per problem, formatted `<dotted path>: <zod message>`, plus `language: expected "<name>", got "<language>"` when the file's `language` differs from its file name.

- [ ] **Step 1: Write the failing tests**

Build a valid file in the test from `BANDS × GROUPS` (`validFile()` helper, every field `'x'`, source `'CPCB National AQI'`), then mutate copies:

```ts
test('BAND_KEYS matches BANDS order', () => {
  expect(BAND_KEYS).toEqual(BANDS.map((b) => b.band));
});
test('GROUPS are in the spec order', () => {
  expect(GROUPS).toEqual(['general', 'children', 'asthma_copd', 'elderly', 'heart', 'pregnant']);
});
test('a file missing severe.heart fails with that path', () => {
  const f = validFile(); delete f.entries.severe.heart;
  expect(checkAdviceFile('en', f)).toEqual([expect.stringMatching(/^entries\.severe\.heart: /)]);
});
test.each([
  ['unknown group', (f) => { f.entries.good.asthma = f.entries.good.general; }],
  ['unknown band', (f) => { f.entries.Severe = f.entries.severe; }],
  ['unknown field', (f) => { f.entries.good.general.notes = 'x'; }],
  ['blank field', (f) => { f.entries.good.general.mask = '   '; }],
  ['mask over 140', (f) => { f.entries.good.general.mask = 'a'.repeat(141); }],
  ['effects over 200', (f) => { f.entries.good.general.effects = 'a'.repeat(201); }],
])('rejects %s', (_name, mutate) => { const f = validFile(); mutate(f); expect(checkAdviceFile('en', f)).not.toEqual([]); });
test.each(['CPCB', 'CPCB blog', 'see CPCB National AQI page', 'CPCB National AQI + CPCB National AQI', 'CPCB National AQI +', ''])
  ('rejects source %j', (source) => { ... expect(AdviceSchema.safeParse({ ...ok, source }).success).toBe(false); });
test.each(['WHO AQG 2021', 'CPCB National AQI + MoHFW air pollution advisory', 'MoHFW air pollution advisory (general advice)'])
  ('accepts source %j', ...);
test('language must match the file name', () => {
  expect(checkAdviceFile('hi', validFile())).toEqual(['language: expected "hi", got "en"']);
});
test('a valid file has no problems', () => { expect(checkAdviceFile('en', validFile())).toEqual([]); });
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @airtruth/aqi exec vitest run test/advice.schema.test.ts`
Expected: FAIL, because `../src/advice/schema` does not exist.

- [ ] **Step 3: Implement `src/advice/schema.ts`**

Text fields use `z.string().trim().min(1).max(n)`. `source` is a `z.string().refine(isValidSource, …)`: strip the optional `GENERAL_ADVICE_SUFFIX`, split on `' + '`, and require every part to be in `SOURCE_NAMES`, with at least one part and no duplicates. `checkAdviceFile` maps `safeParse(data).error.issues` to `` `${issue.path.join('.')}: ${issue.message}` ``; a root-level issue (empty path) prints as `(root): <message>`. It adds the language line only when the parse succeeded. This file does not import `node:*` or the JSON.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @airtruth/aqi test`
Expected: PASS, 83 + new tests.

- [ ] **Step 5: Commit**

```bash
git add packages/aqi/src/advice/schema.ts packages/aqi/test/advice.schema.test.ts
git commit -m "feat(aqi): advice file schema and checker"
```

---

### Task 2: Sourced English content and `getAdvice`

**Files:**

- Create: `packages/aqi/src/advice/en.json`, `packages/aqi/src/advice/SOURCES.md`, `packages/aqi/src/advice/index.ts`
- Modify: `packages/aqi/src/index.ts`
- Test: `packages/aqi/test/advice.test.ts`

**Interfaces:**

- Consumes: Task 1 `AdviceFileSchema`, `GROUPS`, `BAND_KEYS`, `GENERAL_ADVICE_SUFFIX`, `checkAdviceFile`, `type Advice`, `type Group`.
- Produces (all re-exported from `src/index.ts`): `DISCLAIMER_EN`, `getAdvice(band: Band, group: Group, language?: 'en'): Readonly<Advice>`, `GROUPS`, `AdviceFileSchema`, `checkAdviceFile`, `type Advice`, `type Group`. The returned object is deep-frozen and is the same object on every call.

- [ ] **Step 1: Write the failing tests**

`advice.test.ts` imports from `'../src'` and `import en from '../src/advice/en.json'`. Define `const SENSITIVE = GROUPS.filter((g) => g !== 'general')`.

```ts
test('en.json is valid with all 36 entries', () => {
  expect(checkAdviceFile('en', en)).toEqual([]);
  expect(BAND_KEYS.flatMap((b) => GROUPS.map((g) => getAdvice(b, g)))).toHaveLength(36);
});
test('disclaimer', () => {
  expect(DISCLAIMER_EN).toBe('General guidance, not medical advice.');
  expect(en.disclaimer).toBe(DISCLAIMER_EN);
});
test('mask: not needed at good and satisfactory', ...);          // every group: /not needed/i, not /N95/
test('mask: N95 or N99 offered to sensitive groups at moderate', ...); // SENSITIVE: /N95 or N99/; general: /not needed/i
test('mask: N95 or N99 for everyone from poor', ...);            // poor..severe, every group: /N95 or N99/
test('mask: cloth called out at very poor and severe', ...);     // every group: /cloth/i and /not (effective|work)/i
test('getAdvice severe/asthma_copd mask mentions N95', () => {
  expect(getAdvice('severe', 'asthma_copd').mask).toMatch(/N95/);
});
test('asthma_copd keeps prescribed medicines from moderate up', ...); // watch_for /prescribed medicines/i  (C2)
test('heart watches for chest discomfort or pain from moderate up', ...); // watch_for /chest discomfort or pain/i  (C1)
test('children, elderly and pregnant restrict outdoor time from poor', ...); // outdoors /restrict|indoors/i
test('everyone is told to stay indoors at severe', ...);         // every group outdoors /indoors/i
test('indoors: no special precautions below poor; windows from poor', ...); // /no special precautions/i ; /windows/i
test('pregnant effects mention the unborn child from moderate up', ...); // /womb|unborn/i (p.8 §6)
test('(general advice) entries repeat the general precautions', () => {
  for (const b of BAND_KEYS) for (const g of SENSITIVE) {
    const a = getAdvice(b, g);
    if (a.source.endsWith(GENERAL_ADVICE_SUFFIX)) {
      const gen = getAdvice(b, 'general');
      expect([a.mask, a.outdoors, a.indoors]).toEqual([gen.mask, gen.outdoors, gen.indoors]);
    }
  }
  for (const b of BAND_KEYS) expect(getAdvice(b, 'general').source).not.toMatch(/\(general advice\)$/);
});
test('no entry reads as a diagnosis or a dose', ...);  // no field matches /diagnos|\bdos(e|age)\b|you have (asthma|copd|heart)/i
test('returned advice is frozen and shared', () => {
  const a = getAdvice('poor', 'children');
  expect(Object.isFrozen(a)).toBe(true);
  expect(() => { (a as { mask: string }).mask = 'x'; }).toThrow(TypeError);
  expect(getAdvice('poor', 'children')).toBe(a);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @airtruth/aqi exec vitest run test/advice.test.ts`
Expected: FAIL, because `en.json` and `getAdvice` do not exist yet.

- [ ] **Step 3: Write `SOURCES.md`**

Copy the Source digest above verbatim. Add the URL, the retrieval date (the day you write it) and one line on the `source` grammar and the `(general advice)` suffix. Download the PDF yourself and check every quote against the rendered page (text extraction garbles this scan; render the pages, for example with PyMuPDF, and read them). Fix any quote that differs and note the fix in the PR.

- [ ] **Step 4: Write `en.json`, entry by entry from `SOURCES.md`**

`{ "language": "en", "disclaimer": "General guidance, not medical advice.", "entries": { <band>: { <group>: Advice } } }`, with bands and groups in the Global Constraints order. Rules per field:

- `effects`: the p.7 "Possible Health Consequences" sentence for the reader's group. `general` gets the healthy-people sentence from Poor up and the vulnerable-population sentence below Poor; the five other groups get the vulnerable-population sentence. `pregnant` from Moderate up adds p.8 §6 (exposure "may affect the unborn child"). Source: `CPCB National AQI + MoHFW air pollution advisory`.
- `outdoors`: the p.7 General Population column for `general` and the Vulnerable Population column for the others. From Poor up, `children`, `elderly` and `pregnant` add Annex II 4(g) ("restrict time outdoors as far as possible"). `general` from Poor up adds p.15 I.9 ("stay indoors where you can").
- `mask` (C3): Good and Satisfactory, and `general` at Moderate: "Not needed." The other groups at Moderate: "If you choose one, a close-fitting N95 or N99 may help for short trips outside." (the PR #55 third review dropped a leading "Usually not needed.", which the source does not say). Poor: "Consider a close-fitting N95 or N99 outdoors." Very Poor and Severe: the Poor text plus "Cloth, paper masks and scarves are not effective."
- `indoors` (C4): "No special precautions." up to Moderate. From Poor: keep doors and windows shut in the morning and late evening and air rooms between 12 and 4 p.m. if needed; an air purifier may help, but not one that makes ozone.
- `watch_for`: `general` at Poor and above: breathlessness, cough, chest discomfort or pain, giddiness or red, watery eyes mean see a doctor (p.15 I.12). `asthma_copd` and `heart` from Moderate up: watch for symptoms getting worse, keep prescribed medicines with you, and get medical advice quickly if symptoms worsen (§II.3, 5, 6). `heart` also names "chest discomfort or pain, giddiness" (C1). Below those bands: "Nothing specific at this level."
- An entry whose mask, outdoors and indoors repeat `general` (for example every group at Good) adds the ` (general advice)` suffix to its `source`.

- [ ] **Step 5: Implement `src/advice/index.ts` and the barrel exports**

`import en from './en.json'`. Parse with `AdviceFileSchema.parse(en)` on the first `getAdvice` call, not at module load, and deep-freeze the result; export `DISCLAIMER_EN` (a literal, so a bad file cannot blank it; a test pins `en.disclaimer` to it) and `getAdvice`. The `language` parameter only accepts `'en'` until a second language exists (spec §13: a language file must be complete; not built now). Add the Produces list to `src/index.ts`, after the geo block, and update its header comment.

- [ ] **Step 6: Run tests**

Run: `pnpm --filter @airtruth/aqi test`
Expected: PASS. If a content test fails, fix `en.json` against `SOURCES.md`. Never loosen the test (CLAUDE.md).

- [ ] **Step 7: Commit**

```bash
git add packages/aqi/src/advice packages/aqi/src/index.ts packages/aqi/test/advice.test.ts
git commit -m "feat(aqi): sourced English health advice and getAdvice"
```

---

### Task 3: `check-advice` CLI, CI wiring and docs sync

**Files:**

- Create: `packages/aqi/scripts/check-advice-dir.ts`, `packages/aqi/scripts/check-advice.ts`, `packages/aqi/scripts/tsconfig.json`, `packages/aqi/test/check-advice.test.ts`
- Modify: `packages/aqi/package.json`, `package.json`, `.github/workflows/ci.yml`, `CONTRIBUTING.md`, `docs/superpowers/plans/2026-10-22-airtruth-1.0.md` (Task 4), `docs/superpowers/specs/2026-10-22-airtruth-design.md` (§10)

**Interfaces:**

- Consumes: `checkAdviceFile` from `../src/advice/schema` (an internal path is fine inside the package).
- Produces: `pnpm --filter @airtruth/aqi check-advice [dir]` (default `src/advice`, resolved from the package root) and root `pnpm check:advice`.

- [ ] **Step 1: Add the tooling**

In `packages/aqi`: `pnpm add -D jiti@^2.7.0 @types/node@^22`. Scripts: `"check-advice": "jiti scripts/check-advice.ts"` and `"typecheck": "tsc --noEmit && tsc --noEmit -p scripts"`. `scripts/tsconfig.json` extends `../tsconfig.json`, sets `"types": ["node"]` and `"include": ["."]`. Root `package.json` gets `"check:advice": "pnpm --filter @airtruth/aqi check-advice"`, and `check` runs it right after `pnpm test`.

- [ ] **Step 2: See the check fail first**

Write `scripts/check-advice.ts`. It reads every `*.json` in the directory (sorted), calls `checkAdviceFile(<file stem>, JSON.parse(text))` and prints `advice: <stem> OK` or `advice: <stem> FAIL` followed by each problem indented two spaces. A JSON syntax error counts as a FAIL that prints the parser message. If the directory has no JSON file, it prints `advice: no files in <dir>`; if it cannot be read, it prints only `advice: cannot read <dir>: <reason>`. Any FAIL, no files or an unreadable directory sets `process.exitCode = 1`. The logic lives in `checkAdviceDir(label, { list, read })` in `scripts/check-advice-dir.ts`, tested in `test/check-advice.test.ts` with an in-memory directory; `check-advice.ts` only wires it to `node:fs`. Prove it fails: copy `src/advice/en.json` into a temporary directory outside the repo (the scratchpad), delete `entries.severe.heart`, and run `pnpm --filter @airtruth/aqi check-advice <that dir>`.
Expected: prints `advice: en FAIL` and `  entries.severe.heart: …`, and the exit code is 1. Then run it on an empty directory: it prints `advice: no files in …` and exits 1.

- [ ] **Step 3: Run it on the real content**

Run: `pnpm --filter @airtruth/aqi check-advice; echo $?`
Expected: `advice: en OK`, then `0`.

- [ ] **Step 4: Wire CI and docs**

- `ci.yml`: after `- run: pnpm test`, add `- name: Advice content check` / `run: pnpm check:advice`.
- `CONTRIBUTING.md` "Health advice content": point to `pnpm check:advice` and to `packages/aqi/src/advice/SOURCES.md` as the quote list each entry must trace to.
- Master plan Task 4: tick nothing. Update its Interfaces (`checkAdviceFile`, `BAND_KEYS`, `SOURCE_NAMES`, `GENERAL_ADVICE_SUFFIX`, the `source` grammar, `SOURCES.md`, jiti), replace the Step 3 content rules with C1–C4, and change the `check-advice` wording to `pnpm check:advice`.
- Spec §10: add one sentence on the `source` grammar and the `(general advice)` suffix, and name the MoHFW 2024 NPCCHH advisory as the document.
- If `CLAUDE.md` is on `main` by then (PR #54), add `check:advice` to its description of `pnpm check`.

- [ ] **Step 5: Full gate**

Run: `pnpm check`
Expected: green. It now includes `advice: en OK`.

- [ ] **Step 6: Commit, then amend issue #5**

```bash
git add packages/aqi package.json pnpm-lock.yaml .github/workflows/ci.yml CONTRIBUTING.md docs
git commit -m "ci(aqi): run the advice content check"
```

Edit issue #5's acceptance criteria to match C1–C4 (palpitations dropped, prescribed medicines instead of rescue inhaler, N95 or N99, short trips). Then open the PR with the title from Global Constraints, the body written to a file (`gh pr create --body-file`), `Closes #5`, and the PR template's advice row answered "Yes — cited in `source` and `SOURCES.md`".
