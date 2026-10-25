import type { ProviderId, Station } from '@airtruth/aqi';
import { vi } from 'vitest';
import { HANDSHAKE_URL } from '../src/session';

// Unix seconds. EXP is 17.5 h after T0; EXP2 is the next day's signature.
export const T0 = 1792600000;
export const EXP = 1792663146;
export const EXP2 = 1792749546;

export const KEY = 'sec+r&t=';
export const KEY_ENCODED = 'sec%2Br%26t%3D';

export const at = (unixSeconds: number): Date => new Date(unixSeconds * 1000);

// The shape of the live keyless handshake (captured 24 October 2026).
export const signature = (expires: number): string =>
  `URLPrefix=aHR0cHM6Ly9vYXEubm90Zi5pbi92MS8=&Expires=${expires}&KeyName=prod-key-1&Signature=niWUxWyCtO3PIEAx5TqjAuCA8sE=`;

type Responder = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// Each call returns a fresh Response: a reused one would have an already-read body.
export const handshake =
  (expires: number): Responder =>
  () =>
    Promise.resolve(
      Response.json({ baseUrl: 'https://oaq.notf.in/v1/', signature: signature(expires) }),
    );

export const respond =
  (body: unknown, status = 200): Responder =>
  () =>
    Promise.resolve(
      typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status }),
    );

export const failing: Responder = respond('upstream down', 503);

export const fetchMock = (impl: Responder) =>
  vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(impl);

// Feed fixtures. The clock is 17:30 IST on 24 October; EXP and EXP2 above are
// already expired then, so feed tests use FEED_EXP and FEED_EXP2.
export const NOW_IST = '2026-10-24T17:30:00+05:30';
export const NOW_SEC = 1792843200;
export const FEED_EXP = NOW_SEC + 63146;
export const FEED_EXP2 = FEED_EXP + 86400;

// The live CPCB record of 24 October, with PM2.5 and PM10 set so that
// computeAqi gives 141 (Moderate, dominant PM10).
export const station103: Station = {
  id: '103',
  name: 'CRRI Mathura Road, Delhi - IITM',
  city: 'Delhi',
  lat: 28.5512005,
  lon: 77.2735737,
  provider: 'cpcb',
  type: 'Reference Station',
  last_seen: '2026-10-24T17:00:00+05:30',
  pm25: 52,
  pm10: 161,
  no2: 16.71,
  so2: null,
  co: 0.25,
  o3: 51.09,
  temp: null,
  humid: null,
  ws: null,
  wd: null,
  rf: null,
  sr: null,
  nh3: null,
  nox: null,
};

// Alert registration fixtures (Task 8).
export const INSTALL_ID = 'abcdefghijklmnop0123';
export const SECRET_A = 'A'.repeat(43);
export const SECRET_B = 'B'.repeat(43);
export const PUSH_TOKEN = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';

/** A valid request body, before the schema rounds its coordinates. */
export const rawRegistration = (overrides: Record<string, unknown> = {}) => ({
  pushToken: PUSH_TOKEN,
  tz: 'Asia/Kolkata',
  digestTime: '07:30',
  digestEnabled: true,
  thresholdBand: 'very_poor',
  places: [
    { kind: 'point', key: 'home', name: 'Home', alerts: true, lat: 28.5512005, lon: 77.2735737 },
    {
      kind: 'station',
      key: 'school',
      name: "Riya's school",
      alerts: false,
      provider: 'cpcb',
      stationId: '103',
    },
  ],
  consentAt: '2026-10-24T12:00:00.000Z',
  ...overrides,
});

/** A station of provider `p` with id `id`, otherwise station 103's values. */
export const stationOf = (p: ProviderId, id: string): Station => ({
  ...station103,
  provider: p,
  id,
});

/** The live feed envelope. */
export const feed = (provider: ProviderId, stations: unknown[]) => ({
  provider,
  generated_at: '2026-10-24T17:16:25+05:30',
  stations,
});

export const ok = (provider: ProviderId, stations: unknown[]): Responder =>
  respond(feed(provider, stations));

/** One station per provider; CPCB's is station 103. */
export const allOk = (): Record<ProviderId, Responder> => ({
  cpcb: ok('cpcb', [station103]),
  airview: ok('airview', [stationOf('airview', '10091')]),
  oaq: ok('oaq', [stationOf('oaq', '44112')]),
  airnet: ok('airnet', [stationOf('airnet', '12031')]),
  aurassure: ok('aurassure', [stationOf('aurassure', '14151')]),
});

/** Answers with each responder in turn, then keeps answering with the last. */
export const inOrder =
  (...responders: Responder[]): Responder =>
  (input, init) => {
    const next = responders.length > 1 ? responders.shift() : responders[0];
    return next!(input, init);
  };

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/**
 * A fake OAQ. The handshake URL goes to `handshakeResponder`. A data URL is
 * routed by its `provider=` segment and must carry an accepted signature,
 * or it gets the live 403 (P2); a provider with no route gets 404. `routes`
 * is read on every call, so tests change a provider between rounds.
 */
export function oaqServer(
  routes: Partial<Record<ProviderId, Responder>>,
  handshakeResponder: Responder = handshake(FEED_EXP),
  accepts: (signature: string) => boolean = (s) =>
    s === signature(FEED_EXP) || s === signature(FEED_EXP2),
) {
  return fetchMock((input, init) => {
    const url = urlOf(input);
    if (url.startsWith(HANDSHAKE_URL)) return handshakeResponder(input, init);
    const sig = url.slice(url.indexOf('?') + 1);
    if (!accepts(sig)) return respond('<Error><Code>AccessDenied</Code></Error>', 403)(input, init);
    const p = /provider=([a-z]+)\//.exec(url)?.[1] as ProviderId | undefined;
    const route = p === undefined ? undefined : routes[p];
    return (route ?? respond('not found', 404))(input, init);
  });
}

/** The calls of a fake OAQ that were data URLs, not handshakes. */
export const dataCalls = (f: ReturnType<typeof fetchMock>): string[] =>
  f.mock.calls.map(([input]) => urlOf(input)).filter((u) => !u.startsWith(HANDSHAKE_URL));

export const handshakeCalls = (f: ReturnType<typeof fetchMock>): number =>
  f.mock.calls.filter(([input]) => urlOf(input).startsWith(HANDSHAKE_URL)).length;

// A fake Expo Push API (Task 9). `ticketFor` answers each message; `requests`
// records what was sent.
export interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}
export function expoServer(
  ticketFor: (message: Record<string, unknown>, index: number) => ExpoTicket = (_m, i) => ({
    status: 'ok',
    id: `t${i}`,
  }),
  status = 200,
) {
  const requests: { body: Record<string, unknown>[]; headers: Headers }[] = [];
  let sent = 0;
  const f = fetchMock(async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>[];
    requests.push({ body, headers: new Headers(init?.headers) });
    if (status !== 200) {
      return Response.json({ errors: [{ code: 'INTERNAL', message: 'down' }] }, { status });
    }
    const data = body.map((m) => ticketFor(m, sent++));
    return Response.json({ data });
  });
  return Object.assign(f, { requests });
}

/** An Analytics Engine binding that records every data point (Task 9b). */
export function metricsSpy() {
  const points: AnalyticsEngineDataPoint[] = [];
  const binding: AnalyticsEngineDataset = {
    writeDataPoint: (p?: AnalyticsEngineDataPoint) => {
      if (p) points.push(p);
    },
  };
  return { binding, points };
}

// A fake Expo getReceipts (Task 9b). `receiptFor` answers each requested id,
// or undefined for "no receipt yet"; `requests` records the ids asked for.
export interface ExpoReceipt {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}
export function receiptsServer(
  receiptFor: (id: string) => ExpoReceipt | undefined = () => ({ status: 'ok' }),
  status = 200,
) {
  const requests: string[][] = [];
  const f = fetchMock(async (_input, init) => {
    const { ids } = JSON.parse(String(init?.body)) as { ids: string[] };
    requests.push(ids);
    if (status !== 200) {
      return Response.json({ errors: [{ code: 'INTERNAL', message: 'down' }] }, { status });
    }
    const data: Record<string, ExpoReceipt> = {};
    for (const id of ids) {
      const r = receiptFor(id);
      if (r) data[id] = r;
    }
    return Response.json({ data });
  });
  return Object.assign(f, { requests });
}

/** A Rate Limiting binding that allows `limit` calls per key, in memory (Task 9b). */
export function fakeLimiter(limit: number) {
  const counts = new Map<string, number>();
  const binding: RateLimit = {
    limit: ({ key }: RateLimitOptions) => {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return Promise.resolve({ success: n <= limit });
    },
  };
  return Object.assign(binding, { counts });
}
