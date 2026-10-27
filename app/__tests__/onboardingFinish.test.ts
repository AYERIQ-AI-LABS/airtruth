import { MAX_PLACES } from '@airtruth/aqi';
import { createMMKV } from 'react-native-mmkv';

import { unregisterAlerts } from '../src/alerts/register';
import { finishOnboarding, type FinishInput } from '../src/onboarding/finish';
import { createPlacesStore, type NewPlace } from '../src/store/places';
import { createSettingsStore } from '../src/store/settings';

// Task 18, D4–D6 and D13, with real stores over an in-memory MMKV (Task 12, P1).
const stores = () => {
  const kv = createMMKV({ id: 'finish-test' });
  return { places: createPlacesStore(kv), settings: createSettingsStore(kv) };
};

const HERE = { lat: 28.567, lon: 77.243 };
const input = (over: Partial<FinishInput> = {}): FinishInput => ({
  location: { status: 'granted', coords: HERE },
  homeName: 'Home',
  pickedKey: null,
  ...over,
});
const city = (n: number): NewPlace => ({
  kind: 'city',
  name: `City ${n}`,
  city: `City ${n}`,
  lat: 10 + n,
  lon: 70 + n,
  alerts: false,
});

describe('finishOnboarding', () => {
  test('granted with a position and no places saves Home there and finishes', () => {
    const s = stores();
    finishOnboarding(input(), s);
    const { places, selectedKey } = s.places.getState();
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ kind: 'point', name: 'Home', ...HERE, alerts: false });
    // Now keeps showing the current location, the same place (D4).
    expect(selectedKey).toBeNull();
    expect(s.settings.getState().onboarded).toBe(true);
  });

  test('granted with no position yet saves nothing and still finishes (D6)', () => {
    const s = stores();
    finishOnboarding(input({ location: { status: 'granted', coords: null } }), s);
    expect(s.places.getState().places).toEqual([]);
    expect(s.settings.getState().onboarded).toBe(true);
  });

  test.each(['denied', 'unavailable', 'idle'] as const)('location %s saves no Home', (status) => {
    const s = stores();
    finishOnboarding(input({ location: { status, coords: HERE } }), s);
    expect(s.places.getState().places).toEqual([]);
    expect(s.settings.getState().onboarded).toBe(true);
  });

  test.each([1, MAX_PLACES])('with %i places already saved, no Home and no throw (P2)', (n) => {
    const s = stores();
    for (let i = 0; i < n; i++) s.places.getState().add(city(i));
    expect(() => finishOnboarding(input(), s)).not.toThrow();
    expect(s.places.getState().places).toHaveLength(n);
    expect(s.places.getState().places.some((p) => p.name === 'Home')).toBe(false);
    expect(s.settings.getState().onboarded).toBe(true);
  });

  test('with the digest turned on, Home gets threshold alerts (D5)', () => {
    const s = stores();
    s.settings.getState().set('digestEnabled', true);
    finishOnboarding(input(), s);
    expect(s.places.getState().places[0]?.alerts).toBe(true);
  });

  test('with the digest on, the place picked in Search gets alerts and the others do not', () => {
    const s = stores();
    const before = s.places.getState().add(city(1));
    const picked = s.places.getState().addAndSelect(city(2));
    s.settings.getState().set('digestEnabled', true);
    finishOnboarding(input({ pickedKey: picked.key }), s);
    const byKey = new Map(s.places.getState().places.map((p) => [p.key, p]));
    expect(byKey.get(picked.key)?.alerts).toBe(true);
    expect(byKey.get(before.key)?.alerts).toBe(false);
    expect(s.places.getState().places).toHaveLength(2);
  });

  test('a picked place whose alerts are already on stays on', () => {
    const s = stores();
    const picked = s.places.getState().addAndSelect({ ...city(2), alerts: true });
    s.settings.getState().set('digestEnabled', true);
    finishOnboarding(input({ pickedKey: picked.key }), s);
    expect(s.places.getState().places[0]?.alerts).toBe(true);
  });

  test('with the digest off, no alerts change', () => {
    const s = stores();
    const picked = s.places.getState().addAndSelect(city(2));
    finishOnboarding(input({ pickedKey: picked.key }), s);
    expect(s.places.getState().places[0]?.alerts).toBe(false);
  });

  test('a pickedKey that names no saved place changes nothing', () => {
    const s = stores();
    s.places.getState().add(city(1));
    s.settings.getState().set('digestEnabled', true);
    expect(() => finishOnboarding(input({ pickedKey: 'gone' }), s)).not.toThrow();
    expect(s.places.getState().places[0]?.alerts).toBe(false);
    expect(s.settings.getState().onboarded).toBe(true);
  });
});

describe('unregisterAlerts (local part, D13)', () => {
  test('turns off the digest and every place alert', async () => {
    const s = stores();
    s.settings.getState().set('digestEnabled', true);
    s.places.getState().add({ ...city(1), alerts: true });
    s.places.getState().add(city(2));
    s.places.getState().add({ ...city(3), alerts: true });
    await unregisterAlerts(s);
    expect(s.settings.getState().digestEnabled).toBe(false);
    expect(s.places.getState().places.map((p) => p.alerts)).toEqual([false, false, false]);
  });
});
