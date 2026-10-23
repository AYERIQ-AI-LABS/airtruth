import { z } from 'zod';

/** The five OAQ networks, in the order the app fetches them. */
export const ProviderId = z.enum(['cpcb', 'airview', 'oaq', 'airnet', 'aurassure']);
export type ProviderId = z.infer<typeof ProviderId>;

const reading = z.number().nullable().optional();

/**
 * One element of `provider={p}/live/global/all_stations_latest.json` `.stations`.
 * Loose: OAQ adds keys this app does not use (CPCB sends `rf`, `sr`, `nox`), and
 * they are kept rather than rejected.
 */
export const StationSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  provider: ProviderId,
  type: z.string(),
  last_seen: z.string(),
  pm25: reading,
  pm10: reading,
  no2: reading,
  so2: reading,
  co: reading,
  o3: reading,
  nh3: reading,
  temp: reading,
  humid: reading,
  ws: reading,
  wd: reading,
});
export type Station = z.infer<typeof StationSchema>;

/** The feed envelope only; stations are checked one by one in `parseFeed`. */
export const FeedSchema = z.looseObject({
  provider: ProviderId,
  generated_at: z.string(),
  stations: z.array(z.unknown()),
});

export interface ParsedFeed {
  provider: ProviderId;
  generatedAt: string;
  stations: Station[];
  /** Stations dropped because they failed the schema or named another provider. */
  rejected: number;
}

/**
 * Parses one provider's feed. A malformed envelope throws (`ZodError`), since
 * that means the API changed; a malformed station is dropped and counted, so
 * one bad record cannot hide every other station of that provider.
 */
export function parseFeed(json: unknown): ParsedFeed {
  const feed = FeedSchema.parse(json);
  const stations: Station[] = [];
  let rejected = 0;
  for (const raw of feed.stations) {
    const result = StationSchema.safeParse(raw);
    if (result.success && result.data.provider === feed.provider) {
      stations.push(result.data);
    } else {
      rejected += 1;
    }
  }
  return { provider: feed.provider, generatedAt: feed.generated_at, stations, rejected };
}

export type StationKind = 'reference' | 'sensor';

/** CPCB stations are typed "Reference Station"; every other network says "Sensor". */
export function kindOf(s: Station): StationKind {
  return /reference/i.test(s.type) ? 'reference' : 'sensor';
}
