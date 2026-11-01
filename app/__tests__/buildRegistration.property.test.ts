import { MAX_PLACES, placeName, ProviderId, RegistrationSchema } from '@airtruth/aqi';
import fc from 'fast-check';

import { buildRegistration } from '../src/alerts/registration';
import type { Place } from '../src/store/places';

// Review Focus 4: whatever the stores hold, the body the app builds is one the
// worker accepts, and no place is lost on the way.
const coord = (limit: number) =>
  fc.oneof(
    fc.double({ min: -limit, max: limit, noNaN: true }),
    fc.constantFrom(0, -0, limit, -limit, 12.3455, -12.3455, 0.0005, -0.0005),
  );
const name = fc
  .string({ unit: 'grapheme', minLength: 1, maxLength: 60 })
  .map(placeName)
  .filter((n): n is string => n !== null);
const shared = { name, alerts: fc.boolean(), createdAt: fc.nat(), lat: coord(90), lon: coord(180) };
const place: fc.Arbitrary<Omit<Place, 'key'>> = fc.oneof(
  fc.record({ ...shared, kind: fc.constant('point' as const) }),
  fc.record({ ...shared, kind: fc.constant('city' as const), city: fc.constant('Pune') }),
  fc.record({
    ...shared,
    kind: fc.constant('station' as const),
    provider: fc.constantFrom(...ProviderId.options),
    stationId: fc.stringMatching(/^[A-Za-z0-9_]{1,64}$/),
  }),
);

test('every built registration parses with RegistrationSchema and keeps every key', () => {
  fc.assert(
    fc.property(
      fc.array(place, { minLength: 1, maxLength: MAX_PLACES }),
      fc.boolean(),
      fc.constantFrom('poor', 'very_poor', 'severe' as const),
      (raw, digestEnabled, thresholdBand) => {
        const places = raw.map((p, i) => ({ ...p, key: `k${i}` }) as Place);
        const reg = buildRegistration(
          { digestEnabled, digestTime: '23:45', thresholdBand },
          places,
          'Asia/Kolkata',
          '2026-10-31T06:00:00.000Z',
          'ExponentPushToken[abc]',
        );
        const parsed = RegistrationSchema.safeParse(reg);
        expect(parsed.success).toBe(true);
        // The schema rounds too; already-rounded values come back unchanged.
        expect(parsed.data).toEqual(reg);
        expect(reg.places.map((p) => p.key)).toEqual(places.map((p) => p.key));
      },
    ),
  );
});
