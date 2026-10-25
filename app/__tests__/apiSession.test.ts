import { HANDSHAKE_URL } from '../src/api/config';
import { ApiError } from '../src/api/errors';
import { getSignature, type Session } from '../src/api/session';
import {
  calledUrls,
  handshakeBody,
  json,
  makeDeps,
  NOW_SEC,
  signature,
  status,
  WORKER,
  workerBody,
  type Answer,
} from '../test/apiFakes';

const SESSION_URL = `${WORKER}/v1/session`;

/** Routes the worker and the handshake to the given answers; anything else is a test bug. */
function routes(worker: () => Answer, handshake: () => Answer = () => json(handshakeBody())) {
  return (url: string): Answer => {
    if (url === SESSION_URL) return worker();
    if (url === HANDSHAKE_URL) return handshake();
    throw new Error(`unexpected fetch ${url}`);
  };
}

const stored = (tag: string, expiresAt = NOW_SEC + 86_400): string =>
  JSON.stringify({
    baseUrl: 'https://oaq.notf.in/v1/',
    signature: signature(tag, expiresAt),
    expiresAt,
  });

afterEach(() => {
  jest.useRealTimers();
});

test('worker 500 → direct keyless handshake is used and stored under "session"', async () => {
  const deps = makeDeps(routes(() => status(500)));
  const session = await getSignature(deps);
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL, HANDSHAKE_URL]);
  expect(session.signature).toContain('Signature=direct');
  expect(session.expiresAt).toBe(NOW_SEC + 86_400);
  expect(JSON.parse(deps.store.getString('session')!)).toEqual(session);
});

test.each<[string, () => Answer]>([
  ['502', () => status(502)],
  ['a network error', () => 'network'],
  ['a body that is not a session', () => json({ baseUrl: 'http://evil/', signature: 's' })],
  ['a session inside its last 30 minutes', () => json(workerBody('worker', NOW_SEC + 1700))],
])('worker answering %s → direct handshake', async (_, worker) => {
  const deps = makeDeps(routes(worker));
  const session = await getSignature(deps);
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL, HANDSHAKE_URL]);
  expect(session.signature).toContain('Signature=direct');
});

test('workerUrl null → only the handshake is fetched', async () => {
  const deps = makeDeps(
    routes(() => status(500)),
    { workerUrl: null },
  );
  await getSignature(deps);
  expect(calledUrls(deps.fetch)).toEqual([HANDSHAKE_URL]);
});

test('worker 200 with a fresh session → no handshake', async () => {
  const deps = makeDeps(routes(() => json(workerBody())));
  const session = await getSignature(deps);
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL]);
  expect(session).toEqual(workerBody());
});

test('stored fresh session → no fetch at all', async () => {
  const deps = makeDeps(routes(() => status(500)));
  deps.store.set('session', stored('kept'));
  const session = await getSignature(deps);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(session.signature).toContain('Signature=kept');
});

test('stored session 29 minutes from expiry → refreshed', async () => {
  const deps = makeDeps(routes(() => json(workerBody())));
  deps.store.set('session', stored('old', NOW_SEC + 29 * 60));
  const session = await getSignature(deps);
  expect(session.signature).toContain('Signature=worker');
  expect(JSON.parse(deps.store.getString('session')!)).toEqual(session);
});

test.each([
  'not json',
  '{"baseUrl":"x"}',
  '{"baseUrl":"http://a/","signature":"s","expiresAt":1}',
  'null',
])('stored %p → ignored, refetched, not thrown', async (raw) => {
  const deps = makeDeps(routes(() => json(workerBody())));
  deps.store.set('session', raw);
  const session = await getSignature(deps);
  expect(session.signature).toContain('Signature=worker');
});

test('rejected = stored signature → refreshed', async () => {
  const deps = makeDeps(routes(() => json(workerBody('fresh'))));
  deps.store.set('session', stored('revoked'));
  const session = await getSignature(deps, signature('revoked'));
  expect(session.signature).toContain('Signature=fresh');
});

test('rejected, and the worker hands back the same signature → handshake used', async () => {
  const deps = makeDeps(routes(() => json(workerBody('revoked'))));
  deps.store.set('session', stored('revoked'));
  const session = await getSignature(deps, signature('revoked'));
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL, HANDSHAKE_URL]);
  expect(session.signature).toContain('Signature=direct');
});

test('rejected ≠ stored signature (already refreshed by another call) → stored returned, no fetch', async () => {
  const deps = makeDeps(routes(() => status(500)));
  deps.store.set('session', stored('newer'));
  const session = await getSignature(deps, signature('revoked'));
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(session.signature).toContain('Signature=newer');
});

test('five concurrent getSignature calls → one handshake', async () => {
  const deps = makeDeps(
    routes(() => status(500)),
    { workerUrl: null },
  );
  const sessions = await Promise.all([1, 2, 3, 4, 5].map(() => getSignature(deps)));
  expect(deps.fetch).toHaveBeenCalledTimes(1);
  expect(new Set(sessions.map((s: Session) => s.signature)).size).toBe(1);
});

test('five concurrent refreshes of a rejected signature → one handshake', async () => {
  const deps = makeDeps(
    routes(() => status(500)),
    { workerUrl: null },
  );
  deps.store.set('session', stored('revoked'));
  await Promise.all([1, 2, 3, 4, 5].map(() => getSignature(deps, signature('revoked'))));
  expect(deps.fetch).toHaveBeenCalledTimes(1);
});

test('a later call after a failed refresh tries again', async () => {
  let fail = true;
  const deps = makeDeps(
    routes(
      () => status(500),
      () => (fail ? status(500) : json(handshakeBody())),
    ),
    { workerUrl: null },
  );
  await expect(getSignature(deps)).rejects.toThrow('no session');
  fail = false;
  await expect(getSignature(deps)).resolves.toMatchObject({ baseUrl: 'https://oaq.notf.in/v1/' });
});

test('both fail, stored session 10 minutes from expiry → stored returned', async () => {
  const deps = makeDeps(
    routes(
      () => status(500),
      () => status(500),
    ),
  );
  deps.store.set('session', stored('old', NOW_SEC + 600));
  const session = await getSignature(deps);
  expect(session.signature).toContain('Signature=old');
});

test('after a failed refresh, the stored session serves without refetching for 60 s', async () => {
  let t = NOW_SEC * 1000;
  const deps = makeDeps(
    routes(
      () => status(500),
      () => status(500),
    ),
    { now: () => t },
  );
  deps.store.set('session', stored('old', NOW_SEC + 600));
  await getSignature(deps);
  expect(deps.fetch).toHaveBeenCalledTimes(2);
  t += 59_000;
  await expect(getSignature(deps)).resolves.toMatchObject({
    signature: signature('old', NOW_SEC + 600),
  });
  expect(deps.fetch).toHaveBeenCalledTimes(2);
  t += 1_000;
  await getSignature(deps);
  expect(deps.fetch).toHaveBeenCalledTimes(4);
});

test('the cool-down never serves a rejected signature', async () => {
  const deps = makeDeps(
    routes(
      () => status(500),
      () => json(handshakeBody()),
    ),
  );
  deps.store.set('session', stored('old', NOW_SEC + 600));
  deps.fetch.mockClear();
  // First refresh fails (worker 500, handshake 500), starting the cool-down.
  const failing = makeDeps(
    routes(
      () => status(500),
      () => status(500),
    ),
    { store: deps.store },
  );
  await getSignature(failing);
  await expect(getSignature(deps, signature('old', NOW_SEC + 600))).resolves.toMatchObject({
    signature: signature('direct'),
  });
});

test('both fail, stored session is the rejected one → ApiError "no session"', async () => {
  const deps = makeDeps(
    routes(
      () => status(500),
      () => status(500),
    ),
  );
  deps.store.set('session', stored('revoked', NOW_SEC + 600));
  await expect(getSignature(deps, signature('revoked', NOW_SEC + 600))).rejects.toThrow(
    'no session',
  );
});

test('both fail, nothing stored → ApiError status 0 "no session"', async () => {
  const deps = makeDeps(
    routes(
      () => 'network',
      () => 'network',
    ),
  );
  const error = await getSignature(deps).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 0, message: 'no session' });
});

test('a hung worker is abandoned at 10 s and the handshake used', async () => {
  jest.useFakeTimers();
  const deps = makeDeps(routes(() => 'hang'));
  const pending = getSignature(deps);
  await jest.advanceTimersByTimeAsync(9_999);
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL]);
  await jest.advanceTimersByTimeAsync(1);
  const session = await pending;
  expect(calledUrls(deps.fetch)).toEqual([SESSION_URL, HANDSHAKE_URL]);
  expect(session.signature).toContain('Signature=direct');
});

test.each<[string, unknown]>([
  ['no Expires', { baseUrl: 'https://oaq.notf.in/v1/', signature: 'URLPrefix=x&Signature=y' }],
  [
    'a non-numeric Expires',
    { baseUrl: 'https://oaq.notf.in/v1/', signature: 'URLPrefix=x&Expires=soon&Signature=y' },
  ],
  ['an Expires inside the margin', handshakeBody('direct', NOW_SEC + 1700)],
  ['an http baseUrl', { ...handshakeBody(), baseUrl: 'http://oaq.notf.in/v1/' }],
])('handshake with %s → treated as failure', async (_, body) => {
  const deps = makeDeps(
    routes(
      () => status(500),
      () => json(body),
    ),
    { workerUrl: null },
  );
  await expect(getSignature(deps)).rejects.toThrow('no session');
  expect(deps.store.getString('session')).toBeUndefined();
});
