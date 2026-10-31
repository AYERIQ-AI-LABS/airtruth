import {
  RegistrationSchema,
  roundCoord,
  type Place as AlertPlace,
  type Registration,
} from '@airtruth/aqi';

import type { Place } from '../store/places';
import type { Settings } from '../store/settings';

const FALLBACK_TZ = 'Asia/Kolkata';

/**
 * The phone's IANA time zone, or Asia/Kolkata when it is missing or one the
 * worker would refuse, such as an offset (Task 19, D18).
 */
export function deviceTimeZone(
  read: () => string | undefined = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  const tz = read();
  return RegistrationSchema.shape.tz.safeParse(tz).success ? (tz as string) : FALLBACK_TZ;
}

// Task 8's PlaceSchema has no city kind, so a city goes as a point at its
// saved centroid (Task 12, D6; plan D8). Points leave the phone rounded.
function alertPlace(p: Place): AlertPlace {
  const shared = { key: p.key, name: p.name, alerts: p.alerts };
  if (p.kind === 'station') {
    return { ...shared, kind: 'station', provider: p.provider, stationId: p.stationId };
  }
  return { ...shared, kind: 'point', lat: roundCoord(p.lat), lon: roundCoord(p.lon) };
}

/**
 * The body of `PUT /v1/alerts/:installId`. Every saved place goes, each with
 * its own alerts flag: the digest covers all of them and `alerts` gates the
 * threshold pushes only (Task 8, D7).
 */
export function buildRegistration(
  settings: Pick<Settings, 'digestEnabled' | 'digestTime' | 'thresholdBand'>,
  places: readonly Place[],
  tz: string,
  consentAt: string,
  pushToken: string,
): Registration {
  return {
    pushToken,
    tz,
    digestTime: settings.digestTime,
    digestEnabled: settings.digestEnabled,
    thresholdBand: settings.thresholdBand,
    places: places.map(alertPlace),
    consentAt,
  };
}
