import { describe, expect, test } from 'vitest';
import {
  BAND_KEYS,
  checkAdviceFile,
  DISCLAIMER_EN,
  GENERAL_ADVICE_SUFFIX,
  getAdvice,
  GROUPS,
  type Advice,
  type Band,
  type Group,
} from '../src';
import en from '../src/advice/en.json';

const SENSITIVE = GROUPS.filter((g) => g !== 'general');
const FROM_MODERATE: Band[] = ['moderate', 'poor', 'very_poor', 'severe'];
const FROM_POOR: Band[] = ['poor', 'very_poor', 'severe'];
const FIELDS = ['effects', 'mask', 'outdoors', 'indoors', 'watch_for'] as const;

function each(bands: readonly Band[], groups: readonly Group[], check: (a: Advice) => void) {
  for (const b of bands) for (const g of groups) check(getAdvice(b, g));
}

describe('en.json', () => {
  test('is valid with all 36 entries', () => {
    expect(checkAdviceFile('en', en)).toEqual([]);
    expect(BAND_KEYS.flatMap((b) => GROUPS.map((g) => getAdvice(b, g)))).toHaveLength(36);
  });

  test('carries the disclaimer', () => {
    expect(DISCLAIMER_EN).toBe('General guidance, not medical advice.');
    expect(en.disclaimer).toBe(DISCLAIMER_EN);
  });

  test('passes the suffix rules in the schema itself, not only in these tests', () => {
    const f = JSON.parse(JSON.stringify(en)) as typeof en;
    f.entries.poor.children.source = `CPCB National AQI${GENERAL_ADVICE_SUFFIX}`;
    expect(checkAdviceFile('en', f)).toEqual([
      expect.stringMatching(/^entries\.poor\.children\.source: /),
    ]);
  });
});

describe('mask ladder', () => {
  test('not needed at good and satisfactory', () => {
    each(['good', 'satisfactory'], GROUPS, (a) => {
      expect(a.mask).toMatch(/not needed/i);
      expect(a.mask).not.toMatch(/N95/);
    });
  });

  test('N95 or N99 offered to sensitive groups at moderate, not to general', () => {
    each(['moderate'], SENSITIVE, (a) => expect(a.mask).toMatch(/N95 or N99/));
    expect(getAdvice('moderate', 'general').mask).toMatch(/not needed/i);
  });

  test('moderate mask keeps the source hedge: may help, for short trips', () => {
    // p.16 III.1: "These masks may help provided the period of exposure is short".
    each(['moderate'], SENSITIVE, (a) => expect(a.mask).toMatch(/may help.*short/i));
  });

  test('moderate mask for sensitive groups is the source optional choice, no added hedge', () => {
    // p.16 III.1 "If you choose to use face mask"; C3 "if you choose one".
    each(['moderate'], SENSITIVE, (a) => expect(a.mask).toMatch(/^If you choose one, /));
  });

  test('N95 or N99 for everyone from poor', () => {
    each(FROM_POOR, GROUPS, (a) => expect(a.mask).toMatch(/N95 or N99/));
  });

  test('cloth called out as not effective at very poor and severe', () => {
    each(['very_poor', 'severe'], GROUPS, (a) => {
      expect(a.mask).toMatch(/cloth/i);
      expect(a.mask).toMatch(/not (effective|work)/i);
    });
  });

  test('severe/asthma_copd mentions N95', () => {
    expect(getAdvice('severe', 'asthma_copd').mask).toMatch(/N95/);
  });
});

describe('group-specific advice', () => {
  test('asthma_copd keeps prescribed medicines from moderate up', () => {
    each(FROM_MODERATE, ['asthma_copd'], (a) =>
      expect(a.watch_for).toMatch(/prescribed medicines/i),
    );
  });

  test('heart watches for chest discomfort or pain from moderate up', () => {
    each(FROM_MODERATE, ['heart'], (a) => expect(a.watch_for).toMatch(/chest discomfort or pain/i));
  });

  test('children, elderly and pregnant restrict outdoor time from poor', () => {
    each(FROM_POOR, ['children', 'elderly', 'pregnant'], (a) =>
      expect(a.outdoors).toMatch(/restrict|indoors/i),
    );
  });

  test('pregnant effects mention the unborn child from moderate up', () => {
    each(FROM_MODERATE, ['pregnant'], (a) => expect(a.effects).toMatch(/womb|unborn/i));
  });

  test('asthma_copd and heart are told to stay indoors from poor', () => {
    each(FROM_POOR, ['asthma_copd', 'heart'], (a) => expect(a.outdoors).toMatch(/indoors/i));
  });

  test('every group gets the danger symptoms and a doctor from poor', () => {
    each(FROM_POOR, GROUPS, (a) => {
      expect(a.watch_for).toMatch(/breathless/i);
      expect(a.watch_for).toMatch(/doctor/i);
    });
  });

  test('every group watches for chest pain and giddiness from poor', () => {
    // p.15 I.12 and Annex II 4(f) list both for everyone; no group gets less.
    each(FROM_POOR, GROUPS, (a) => {
      expect(a.watch_for).toMatch(/chest [a-z ]*pain/i);
      expect(a.watch_for).toMatch(/giddiness/i);
    });
  });

  test('every group watches for red or watery eyes from poor', () => {
    // p.15 I.12 and Annex II 4(f) list eye irritation for everyone.
    each(FROM_POOR, GROUPS, (a) => expect(a.watch_for).toMatch(/red or watery eyes/i));
  });

  test('asthma_copd watches for wheezing from poor', () => {
    each(FROM_POOR, ['asthma_copd'], (a) => expect(a.watch_for).toMatch(/wheezing/i));
  });

  test('general is told to stay indoors where it can from poor', () => {
    // p.15 I.9: "remain indoors".
    each(FROM_POOR, ['general'], (a) => expect(a.outdoors).toMatch(/stay indoors where you can/i));
  });

  test('everyone is told to stay indoors at severe', () => {
    each(['severe'], GROUPS, (a) => expect(a.outdoors).toMatch(/indoors/i));
  });

  test('indoors: no special precautions below poor, windows from poor', () => {
    each(['good', 'satisfactory', 'moderate'], GROUPS, (a) =>
      expect(a.indoors).toMatch(/no special precautions/i),
    );
    each(FROM_POOR, GROUPS, (a) => expect(a.indoors).toMatch(/windows/i));
  });
});

describe('effects follow the p.7 table', () => {
  test('low risk at good', () => {
    each(['good'], GROUPS, (a) => expect(a.effects).toBe('Low risk.'));
  });

  test('vulnerable people at satisfactory and moderate, for every group', () => {
    each(['satisfactory', 'moderate'], GROUPS, (a) => {
      expect(a.effects).toMatch(/vulnerable people/i);
      expect(a.effects).not.toMatch(/healthy people|short exposure/i);
    });
  });

  test('general gets the healthy-people column from poor', () => {
    each(FROM_POOR, ['general'], (a) => {
      expect(a.effects).toMatch(/in healthy people on prolonged exposure\.$/);
      expect(a.effects).not.toMatch(/vulnerable/i);
    });
  });

  test('sensitive groups get the vulnerable column, on short exposure, from poor', () => {
    each(FROM_POOR, SENSITIVE, (a) => {
      expect(a.effects).toMatch(/vulnerable people, including this group, on short exposure\./);
      expect(a.effects).not.toMatch(/healthy people/i);
    });
  });

  test('effects escalate band by band', () => {
    const lead: Record<Band, RegExp> = {
      good: /^Low risk\./,
      satisfactory: /^Minor breathing discomfort/,
      moderate: /^Breathing or other health related discomfort/,
      poor: /^Breathing (or other health related )?discomfort/,
      very_poor: /^(Pronounced )?[Rr]espiratory (or other )?illness/,
      severe: /^(Serious )?[Rr]espiratory (or other )?illness/,
    };
    for (const b of BAND_KEYS) each([b], GROUPS, (a) => expect(a.effects).toMatch(lead[b]));
  });
});

describe('content rules', () => {
  test('(general advice) entries repeat the general precautions', () => {
    for (const b of BAND_KEYS) {
      const gen = getAdvice(b, 'general');
      expect(gen.source.endsWith(GENERAL_ADVICE_SUFFIX)).toBe(false);
      for (const g of SENSITIVE) {
        const a = getAdvice(b, g);
        if (a.source.endsWith(GENERAL_ADVICE_SUFFIX)) {
          expect([a.mask, a.outdoors, a.indoors]).toEqual([gen.mask, gen.outdoors, gen.indoors]);
        }
      }
    }
  });

  test('entries that repeat the general precautions say so', () => {
    for (const b of BAND_KEYS) {
      const gen = getAdvice(b, 'general');
      for (const g of SENSITIVE) {
        const a = getAdvice(b, g);
        const same =
          a.mask === gen.mask && a.outdoors === gen.outdoors && a.indoors === gen.indoors;
        expect(a.source.endsWith(GENERAL_ADVICE_SUFFIX), `${b}.${g}`).toBe(same);
      }
    }
  });

  test('no entry reads as a diagnosis or a dose', () => {
    each(BAND_KEYS, GROUPS, (a) => {
      for (const f of FIELDS) {
        expect(a[f]).not.toMatch(/diagnos|\bdos(e|age)\b|you have (asthma|copd|heart)/i);
      }
    });
  });
});

describe('getAdvice', () => {
  test('returns a frozen object that is shared between calls', () => {
    const a = getAdvice('poor', 'children');
    expect(Object.isFrozen(a)).toBe(true);
    expect(() => {
      (a as { mask: string }).mask = 'x';
    }).toThrow(TypeError);
    expect(getAdvice('poor', 'children')).toBe(a);
  });
});
