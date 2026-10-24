import type { Station } from '@airtruth/aqi';
import { vi } from 'vitest';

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
