import { availableEngines, defaultEngine, resolveEngine } from '../src/map/MapProvider';

// Task 16, D10: Google only with the build flag; MapLibre always (ADR-2).
describe('availableEngines', () => {
  test('MapLibre only without the flag, or with anything but true', () => {
    expect(availableEngines({})).toEqual(['maplibre']);
    expect(availableEngines({ googleMapsEnabled: false })).toEqual(['maplibre']);
    expect(availableEngines({ googleMapsEnabled: 'yes' })).toEqual(['maplibre']);
  });

  test('both engines, Google first, with the flag', () => {
    expect(availableEngines({ googleMapsEnabled: true })).toEqual(['google', 'maplibre']);
  });

  test('this build (app.config.ts, googleMapsEnabled false) has MapLibre only', () => {
    expect(availableEngines()).toEqual(['maplibre']);
  });
});

describe('defaultEngine', () => {
  test('Google when available, else MapLibre', () => {
    expect(defaultEngine(['google', 'maplibre'])).toBe('google');
    expect(defaultEngine(['maplibre'])).toBe('maplibre');
    expect(defaultEngine()).toBe('maplibre');
  });
});

describe('resolveEngine', () => {
  test("'google' without the flag resolves to MapLibre (P8: the remote default is google)", () => {
    expect(resolveEngine('google')).toBe('maplibre');
    expect(resolveEngine('google', ['maplibre'])).toBe('maplibre');
  });

  test('a preferred engine the build has wins', () => {
    expect(resolveEngine('google', ['google', 'maplibre'])).toBe('google');
    expect(resolveEngine('maplibre', ['google', 'maplibre'])).toBe('maplibre');
  });

  test('no preference takes the default', () => {
    expect(resolveEngine(undefined, ['google', 'maplibre'])).toBe('google');
    expect(resolveEngine(undefined, ['maplibre'])).toBe('maplibre');
  });
});
