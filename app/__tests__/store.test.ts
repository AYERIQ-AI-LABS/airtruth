import { InstallIdSchema, PlaceSchema } from '@airtruth/aqi';
import { createMMKV, type MMKV } from 'react-native-mmkv';

import {
  createPlacesStore,
  PlaceInvalidError,
  PlaceNameError,
  PlacesFullError,
  type NewPlace,
} from '../src/store/places';
import { createSettingsStore, DEFAULT_SETTINGS } from '../src/store/settings';

// Each createMMKV() under Jest is a fresh in-memory store (plan P1), so a test
// re-creates a store over the same `kv` to stand in for an app restart.
let kv: MMKV;
beforeEach(() => {
  kv = createMMKV({ id: 'store-test' });
});

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${String(n++).padStart(30, '0')}`;
};

const stored = (key: string) =>
  JSON.parse(kv.getString(key)!) as { state: Record<string, unknown> };

describe('settings', () => {
  test('defaults: general, system, digest off at 07:30, very_poor, crash reports off, not onboarded', () => {
    const {
      set: _set,
      resetInstallId: _reset,
      installId: _id,
      ...values
    } = createSettingsStore(kv, {
      newId: counter('A'),
    }).getState();
    expect(values).toEqual({
      group: 'general',
      theme: 'system',
      digestEnabled: false,
      digestTime: '07:30',
      thresholdBand: 'very_poor',
      crashReports: false,
      onboarded: false,
    });
    expect(DEFAULT_SETTINGS).toEqual(values);
  });

  test.each([
    ['empty', undefined],
    ['corrupt', 'not json'],
    ['wrong-typed id', JSON.stringify({ state: { installId: 42 }, version: 1 })],
  ])('installId is generated once and stable across re-creation (%s storage)', (_, blob) => {
    if (blob !== undefined) kv.set('settings', blob);
    const a = createSettingsStore(kv, { newId: () => 'A'.repeat(32) }).getState().installId;
    const b = createSettingsStore(kv, { newId: () => 'B'.repeat(32) }).getState().installId;
    expect(a).toBe('A'.repeat(32));
    expect(b).toBe(a);
    // Written at creation, not at the first set (plan P2, P5).
    expect(stored('settings').state.installId).toBe(a);
  });

  test('the real generator gives an installId that InstallIdSchema accepts', () => {
    const { installId } = createSettingsStore(kv).getState();
    expect(installId).toHaveLength(32);
    expect(InstallIdSchema.safeParse(installId).success).toBe(true);
  });

  test('set persists across re-creation', () => {
    createSettingsStore(kv, { newId: counter('A') })
      .getState()
      .set('theme', 'dark');
    const again = createSettingsStore(kv, { newId: counter('B') }).getState();
    expect(again.theme).toBe('dark');
    expect(stored('settings').state.theme).toBe('dark');
  });

  test('set rejects a malformed digestTime and keeps the old value', () => {
    const store = createSettingsStore(kv, { newId: counter('A') });
    expect(() => store.getState().set('digestTime', '7:30')).toThrow();
    expect(store.getState().digestTime).toBe('07:30');
    store.getState().set('digestTime', '06:45');
    expect(store.getState().digestTime).toBe('06:45');
  });

  test('a bad field falls back alone', () => {
    const id = 'C'.repeat(32);
    kv.set(
      'settings',
      JSON.stringify({
        state: { installId: id, theme: 'dark', thresholdBand: 'bogus' },
        version: 1,
      }),
    );
    const s = createSettingsStore(kv, { newId: counter('A') }).getState();
    expect(s.thresholdBand).toBe('very_poor');
    expect(s.theme).toBe('dark');
    expect(s.installId).toBe(id);
  });

  // Task 16, D10: no engine is chosen until the user picks one (Task 16b's row), so
  // the remote config's default applies.
  test('mapEngine defaults to undefined and persists across re-creation', () => {
    const store = createSettingsStore(kv, { newId: counter('A') });
    expect(store.getState().mapEngine).toBeUndefined();
    store.getState().set('mapEngine', 'maplibre');
    expect(createSettingsStore(kv, { newId: counter('B') }).getState().mapEngine).toBe('maplibre');
    expect(stored('settings').state.mapEngine).toBe('maplibre');
  });

  test('an unknown stored mapEngine falls back to undefined and keeps the rest', () => {
    kv.set(
      'settings',
      JSON.stringify({
        state: { installId: 'D'.repeat(32), theme: 'dark', mapEngine: 'bing' },
        version: 1,
      }),
    );
    const s = createSettingsStore(kv, { newId: counter('A') }).getState();
    expect(s.mapEngine).toBeUndefined();
    expect(s.theme).toBe('dark');
    expect(stored('settings').state).not.toHaveProperty('mapEngine');
  });

  // Task 19, D10: a 403 means the server holds this id under another secret, so
  // the install takes a new id along with the new secret (Task 8, D11).
  test('resetInstallId draws a new valid id and persists it', () => {
    const store = createSettingsStore(kv, { newId: counter('A') });
    const before = store.getState().installId;
    store.getState().resetInstallId();
    const after = store.getState().installId;
    expect(after).not.toBe(before);
    expect(InstallIdSchema.safeParse(after).success).toBe(true);
    expect(createSettingsStore(kv, { newId: counter('B') }).getState().installId).toBe(after);
  });

  test('a corrupt settings blob still ends hydrated', () => {
    kv.set('settings', 'not json');
    expect(createSettingsStore(kv, { newId: counter('A') }).persist.hasHydrated()).toBe(true);
  });

  test('two installs get different ids from the real generator', () => {
    const a = createSettingsStore(createMMKV({ id: 'one' })).getState().installId;
    const b = createSettingsStore(createMMKV({ id: 'two' })).getState().installId;
    expect(a).not.toBe(b);
  });

  test('a valid stored blob is not rewritten on re-creation', () => {
    createSettingsStore(kv, { newId: counter('A') })
      .getState()
      .set('theme', 'dark');
    const set = jest.spyOn(kv, 'set');
    createSettingsStore(kv, { newId: counter('B') });
    expect(set).not.toHaveBeenCalled();
  });

  test('a valid stored installId is reused without drawing a new one', () => {
    createSettingsStore(kv, { newId: () => 'A'.repeat(32) });
    const newId = jest.fn(() => 'B'.repeat(32));
    expect(createSettingsStore(kv, { newId }).getState().installId).toBe('A'.repeat(32));
    expect(newId).not.toHaveBeenCalled();
  });

  test('a bad field dropped on load is also cleaned out of storage', () => {
    kv.set(
      'settings',
      JSON.stringify({
        state: { installId: 'C'.repeat(32), thresholdBand: 'bogus', theme: 'dark' },
        version: 1,
      }),
    );
    createSettingsStore(kv, { newId: counter('A') });
    expect(stored('settings').state).toMatchObject({ thresholdBand: 'very_poor', theme: 'dark' });
  });

  test('a blob of another version is validated, not dropped', () => {
    kv.set('settings', JSON.stringify({ state: { theme: 'light' }, version: 0 }));
    expect(createSettingsStore(kv, { newId: counter('A') }).getState().theme).toBe('light');
  });
});

describe('places', () => {
  const NOW = 1_761_400_000_000;
  const point = (i: number): NewPlace => ({
    kind: 'point',
    name: `Point ${i}`,
    alerts: false,
    lat: 28 + i / 100,
    lon: 77,
  });
  const station: NewPlace = {
    kind: 'station',
    name: 'CRRI Mathura Road',
    alerts: true,
    provider: 'cpcb',
    stationId: '103',
    lat: 28.551,
    lon: 77.274,
  };
  const delhi = (lat = 28.61, lon = 77.21): NewPlace => ({
    kind: 'city',
    name: 'Delhi',
    alerts: false,
    city: 'Delhi',
    lat,
    lon,
  });
  const sequence =
    (...ks: string[]) =>
    () =>
      ks.shift()!;
  const make = (newKey: () => string = counter('k')) =>
    createPlacesStore(kv, { now: () => NOW, newKey });
  const keys = (store: ReturnType<typeof make>) => store.getState().places.map((p) => p.key);

  test('add stores a trimmed name, a key and createdAt, and appends in order', () => {
    const store = make(sequence('home', 'crri'));
    const home = store.getState().add({ ...point(0), name: '  Home  ' });
    store.getState().add(station);
    expect(home).toEqual({ ...point(0), name: 'Home', key: 'home', createdAt: NOW });
    expect(store.getState().places.map((p) => p.name)).toEqual(['Home', 'CRRI Mathura Road']);
    expect(store.getState().places[0]).toEqual(home);
  });

  test('the 11th add throws PlacesFullError and keeps 10', () => {
    const store = make();
    for (let i = 0; i < 10; i++) store.getState().add(point(i));
    expect(() => store.getState().add(point(10))).toThrow(PlacesFullError);
    expect(store.getState().places).toHaveLength(10);
  });

  test('adding a saved station again returns the existing place', () => {
    const store = make();
    const first = store.getState().add(station);
    const again = store.getState().add({ ...station, name: 'Another name' });
    expect(again).toEqual(first);
    expect(store.getState().places).toHaveLength(1);
  });

  test('adding a city with the same name within 50 km returns the existing place', () => {
    const store = make();
    const first = store.getState().add(delhi());
    // The centroid moved about 3 km since it was saved.
    expect(store.getState().add(delhi(28.637, 77.21))).toEqual(first);
    expect(store.getState().places).toHaveLength(1);
  });

  test('a same-name city 200 km away, and a second point at the same spot, are added', () => {
    const store = make();
    store.getState().add(delhi());
    store.getState().add(delhi(30.41, 77.21));
    store.getState().add(point(1));
    store.getState().add(point(1));
    expect(store.getState().places).toHaveLength(4);
  });

  test('add and rename cap names at 40 and reject blank names', () => {
    const store = make();
    const p = store.getState().add({ ...point(0), name: 'x'.repeat(50) });
    expect(p.name).toBe('x'.repeat(40));
    expect(() => store.getState().add({ ...point(1), name: '   ' })).toThrow(PlaceNameError);
    expect(store.getState().places).toHaveLength(1);

    store.getState().rename(p.key, `  ${'y'.repeat(45)} `);
    expect(store.getState().places[0]!.name).toBe('y'.repeat(40));
    expect(() => store.getState().rename(p.key, '')).toThrow(PlaceNameError);
    expect(store.getState().places[0]!.name).toBe('y'.repeat(40));
  });

  test('a key collision re-draws', () => {
    const store = make(sequence('k', 'k', 'm'));
    store.getState().add(point(0));
    store.getState().add(point(1));
    expect(keys(store)).toEqual(['k', 'm']);
  });

  test('remove deletes, and removing the selected place clears the selection', () => {
    const store = make();
    const a = store.getState().add(point(0));
    const b = store.getState().add(point(1));
    store.getState().select(b.key);
    store.getState().remove(a.key);
    expect(keys(store)).toEqual([b.key]);
    expect(store.getState().selectedKey).toBe(b.key);
    store.getState().remove(b.key);
    expect(store.getState().places).toEqual([]);
    expect(store.getState().selectedKey).toBeNull();
  });

  describe('reorder', () => {
    const three = () => {
      const store = make(sequence('a', 'b', 'c'));
      for (let i = 0; i < 3; i++) store.getState().add(point(i));
      return store;
    };

    test('applies a permutation', () => {
      const store = three();
      store.getState().reorder(['c', 'a', 'b']);
      expect(keys(store)).toEqual(['c', 'a', 'b']);
    });

    test.each([[['b']], [['a', 'b', 'c', 'x']], [['a', 'a', 'b']], [['a', 'b', 'x']]])(
      'reorder(%j) throws and changes nothing',
      (order) => {
        const store = three();
        expect(() => store.getState().reorder(order)).toThrow();
        expect(keys(store)).toEqual(['a', 'b', 'c']);
      },
    );
  });

  test('toggleAlerts flips one place', () => {
    const store = make();
    const a = store.getState().add(point(0));
    store.getState().add(point(1));
    store.getState().toggleAlerts(a.key);
    expect(store.getState().places.map((p) => p.alerts)).toEqual([true, false]);
    store.getState().toggleAlerts(a.key);
    expect(store.getState().places.map((p) => p.alerts)).toEqual([false, false]);
  });

  test('select sets and clears, and an unknown key leaves the selection', () => {
    const store = make();
    const a = store.getState().add(point(0));
    store.getState().select(a.key);
    expect(store.getState().selectedKey).toBe(a.key);
    store.getState().select('nope');
    expect(store.getState().selectedKey).toBe(a.key);
    store.getState().select(null);
    expect(store.getState().selectedKey).toBeNull();
  });

  test('rename, toggleAlerts and remove of an unknown key change nothing', () => {
    const store = make();
    store.getState().add(point(0));
    const before = store.getState().places;
    store.getState().rename('nope', 'X');
    store.getState().toggleAlerts('nope');
    store.getState().remove('nope');
    expect(store.getState().places).toEqual(before);
  });

  describe('addAndSelect (Task 15, D9)', () => {
    test('adds the place and selects it', () => {
      const store = make(sequence('crri'));
      const place = store.getState().addAndSelect(station);
      expect(place.key).toBe('crri');
      expect(store.getState().places).toEqual([place]);
      expect(store.getState().selectedKey).toBe('crri');
    });

    test('a re-add selects the saved place and adds nothing', () => {
      const store = make();
      const first = store.getState().add(station);
      store.getState().addAndSelect(point(0));
      const again = store.getState().addAndSelect({ ...station, name: 'Other' });
      expect(again).toEqual(first);
      expect(store.getState().places).toHaveLength(2);
      expect(store.getState().selectedKey).toBe(first.key);
    });

    test('at 10 places it throws PlacesFullError and keeps the selection', () => {
      const store = make();
      for (let i = 0; i < 10; i++) store.getState().add(point(i));
      const selected = store.getState().places[3]!.key;
      store.getState().select(selected);
      expect(() => store.getState().addAndSelect(station)).toThrow(PlacesFullError);
      expect(store.getState().selectedKey).toBe(selected);
    });
  });

  test('places and selection survive store re-creation', () => {
    const store = make();
    store.getState().add(station);
    const c = store.getState().add(delhi());
    store.getState().select(c.key);
    const again = make();
    expect(again.getState().places).toEqual(store.getState().places);
    expect(again.getState().selectedKey).toBe(c.key);
  });

  test('a stored blob drops invalid places and a dangling selection', () => {
    const good = { ...point(0), key: 'good', createdAt: NOW };
    const bad = {
      kind: 'point',
      key: 'bad',
      name: 'No lat',
      alerts: false,
      lon: 77,
      createdAt: NOW,
    };
    kv.set(
      'places',
      JSON.stringify({ state: { places: [bad, good], selectedKey: 'bad' }, version: 1 }),
    );
    const store = make();
    expect(store.getState().places).toEqual([good]);
    expect(store.getState().selectedKey).toBeNull();
  });

  test.each([
    ['NaN latitude', { lat: NaN }],
    ['infinite longitude', { lon: Infinity }],
    ['out-of-range latitude', { lat: 91 }],
  ])('add rejects a place it could not restore (%s) and changes nothing', (_, bad) => {
    const store = make();
    expect(() => store.getState().add({ ...point(0), ...bad })).toThrow(PlaceInvalidError);
    expect(store.getState().places).toEqual([]);
    expect(make().getState().places).toEqual([]);
  });

  test('a valid stored blob is not rewritten on re-creation', () => {
    const store = make();
    const a = store.getState().add(point(0));
    store.getState().select(a.key);
    const set = jest.spyOn(kv, 'set');
    make();
    expect(set).not.toHaveBeenCalled();
  });

  test('the first launch over empty storage writes nothing', () => {
    const set = jest.spyOn(kv, 'set');
    make();
    expect(set).not.toHaveBeenCalled();
  });

  test('a corrupt places blob still ends hydrated and is rewritten', () => {
    kv.set('places', 'not json');
    const store = make();
    expect(store.persist.hasHydrated()).toBe(true);
    expect(stored('places').state).toEqual({ places: [], selectedKey: null });
  });

  test('a stored blob with a repeated key keeps the first entry', () => {
    const first = { ...point(0), key: 'dup', createdAt: NOW };
    const second = { ...point(1), key: 'dup', createdAt: NOW };
    kv.set(
      'places',
      JSON.stringify({ state: { places: [first, second], selectedKey: null }, version: 1 }),
    );
    expect(make().getState().places).toEqual([first]);
  });

  test('entries dropped on load are also cleaned out of storage', () => {
    const good = { ...point(0), key: 'good', createdAt: NOW };
    const bad = {
      kind: 'point',
      key: 'bad',
      name: 'No lat',
      alerts: false,
      lon: 77,
      createdAt: NOW,
    };
    kv.set(
      'places',
      JSON.stringify({ state: { places: [bad, good], selectedKey: 'bad' }, version: 1 }),
    );
    make();
    expect(stored('places').state).toEqual({ places: [good], selectedKey: null });
  });

  test('a city saved with different case and spacing is the same city', () => {
    const store = make();
    const first = store.getState().add(delhi());
    const again: NewPlace = {
      kind: 'city',
      name: 'Delhi',
      alerts: false,
      city: ' delhi ',
      lat: 28.62,
      lon: 77.2,
    };
    expect(store.getState().add(again)).toEqual(first);
    expect(store.getState().places).toHaveLength(1);
  });

  test('re-adding a saved station with a blank name returns the saved place', () => {
    const store = make();
    const first = store.getState().add(station);
    expect(store.getState().add({ ...station, name: '  ' })).toEqual(first);
  });

  test('renaming an unknown key is a no-op even with a blank name', () => {
    const store = make();
    store.getState().add(point(0));
    expect(() => store.getState().rename('nope', '')).not.toThrow();
    expect(store.getState().places[0]!.name).toBe('Point 0');
  });

  test('a non-array places blob gives an empty list', () => {
    kv.set('places', JSON.stringify({ state: { places: 'x', selectedKey: 3 }, version: 1 }));
    const store = make();
    expect(store.getState().places).toEqual([]);
    expect(store.getState().selectedKey).toBeNull();
  });

  test('keys from the real generator satisfy PlaceSchema keys', () => {
    const p = createPlacesStore(kv).getState().add(point(0));
    expect(p.key).toHaveLength(12);
    const { createdAt: _c, ...registration } = { ...p, lat: 0, lon: 0 };
    expect(PlaceSchema.safeParse(registration).success).toBe(true);
  });
});
