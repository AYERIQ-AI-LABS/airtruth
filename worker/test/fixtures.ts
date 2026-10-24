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
