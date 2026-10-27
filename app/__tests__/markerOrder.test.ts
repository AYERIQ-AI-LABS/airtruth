import {
  expression,
  latest,
  type StylePropertySpecification,
} from '@maplibre/maplibre-gl-style-spec';
import fc from 'fast-check';

import {
  pickStation,
  SORT_KEY_EXPRESSION,
  sortKey,
  type PressedFeature,
} from '../src/map/markerOrder';

// Round 3, 2: the layer's sort key, evaluated by MapLibre's own style spec, must give
// exactly sortKey(): one order for drawing (the layer) and for picking a tap (JS).
const compiled = expression.createExpression(
  SORT_KEY_EXPRESSION as unknown as unknown[],
  'layers[0].layout.symbol-sort-key',
  // The spec JSON types its entries loosely; this one is the symbol-sort-key property.
  latest.layout_symbol['symbol-sort-key'] as unknown as StylePropertySpecification,
);
if (compiled.result !== 'success') throw new Error('the sort key does not parse');
const evaluate = (value: number | null, stale: boolean) =>
  compiled.value.evaluate({ zoom: 10 }, { type: 'Point', properties: { value, stale } } as never);

test('the layer expression and sortKey agree for every value and staleness', () => {
  fc.assert(
    fc.property(
      fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 500 })),
      fc.boolean(),
      (value, stale) => {
        expect(evaluate(value, stale)).toBe(sortKey({ value, stale }));
      },
    ),
  );
});

test('fresh above stale, worse above better, no value lowest', () => {
  const order = [
    sortKey({ value: 450, stale: false }),
    sortKey({ value: 30, stale: false }),
    sortKey({ value: null, stale: false }),
    sortKey({ value: 450, stale: true }),
    sortKey({ value: 30, stale: true }),
    sortKey({ value: null, stale: true }),
  ];
  expect([...order].sort((a, b) => b - a)).toEqual(order);
});

const point = (lon: number, lat: number, props: Record<string, unknown>): PressedFeature => ({
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: props,
});

// Round 3, 1: MapLibre returns the hitbox's features in no drawing order.
describe('pickStation', () => {
  const at = [77.2, 28.6] as const;

  test('the station nearest the tap, even when MapLibre lists a farther one first', () => {
    const far = point(77.2003, 28.6, { id: 'cpcb:far', value: 450, stale: false });
    const near = point(77.20001, 28.6, { id: 'cpcb:near', value: 30, stale: false });
    expect(pickStation([far, near], at)?.properties?.id).toBe('cpcb:near');
  });

  test('of markers at the same spot, the one drawn on top', () => {
    const good = point(77.2, 28.6, { id: 'airnet:good', value: 30, stale: false });
    const severe = point(77.2, 28.6, { id: 'cpcb:severe', value: 450, stale: false });
    const stale = point(77.2, 28.6, { id: 'cpcb:stale', value: 480, stale: true });
    expect(pickStation([good, stale, severe], at)?.properties?.id).toBe('cpcb:severe');
  });

  test('nothing to pick without a station', () => {
    expect(pickStation([], at)).toBeNull();
    expect(pickStation([{ geometry: { type: 'Polygon' }, properties: {} }], at)).toBeNull();
  });
});
