import { z } from 'zod';

import { fetchJson, RetryBudget } from '../src/api/client';
import { HANDSHAKE_URL, OAQ_BASE } from '../src/api/config';
import { ApiError } from '../src/api/errors';
import {
  calledUrls,
  handshakeBody,
  json,
  makeDeps,
  NOW,
  NOW_SEC,
  signature,
  status,
  WORKER,
  type Answer,
} from '../test/apiFakes';

const S = z.object({ ok: z.literal(true) });
const PATH = 'provider=cpcb/live/global/all_stations_latest.json';
const DATA = `${OAQ_BASE}${PATH}`;

/** Data URL answers in order (the last repeats); the handshake answers `handshake`. */
function route(data: Answer[], handshake: () => Answer = () => json(handshakeBody('fresh'))) {
  let i = 0;
  return (url: string): Answer => {
    if (url === HANDSHAKE_URL) return handshake();
    if (url.startsWith(DATA)) return data[Math.min(i++, data.length - 1)]!;
    throw new Error(`unexpected fetch ${url}`);
  };
}

/** Deps with a fresh stored session "stored", no worker, and an unlimited budget. */
function setup(data: Answer[], handshake?: () => Answer, overrides = {}) {
  const deps = makeDeps(route(data, handshake), { workerUrl: null, ...overrides });
  deps.store.set(
    'session',
    JSON.stringify({
      baseUrl: OAQ_BASE,
      signature: signature('stored'),
      expiresAt: NOW_SEC + 86_400,
    }),
  );
  return deps;
}

const dataCalls = (f: jest.Mock) => calledUrls(f).filter((u) => u.startsWith(DATA));
const handshakes = (f: jest.Mock) => calledUrls(f).filter((u) => u === HANDSHAKE_URL);
const ok = () => json({ ok: true });

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test('the data URL is baseUrl + path + "?" + signature', async () => {
  const deps = setup([ok()]);
  await expect(fetchJson(deps, PATH, S)).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toEqual([`${DATA}?${signature('stored')}`]);
});

test('403 → one re-handshake, exactly two data fetches, then success', async () => {
  const deps = setup([status(403), ok()]);
  await expect(fetchJson(deps, PATH, S)).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toEqual([
    `${DATA}?${signature('stored')}`,
    `${DATA}?${signature('fresh')}`,
  ]);
  expect(handshakes(deps.fetch)).toHaveLength(1);
});

test('403 twice → ApiError 403, exactly two data fetches, one handshake, no third attempt', async () => {
  const deps = setup([status(403), status(403), ok()]);
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({ status: 403 });
  expect(dataCalls(deps.fetch)).toHaveLength(2);
  expect(handshakes(deps.fetch)).toHaveLength(1);
});

test('403 then re-sign fails → ApiError 0 "no session", one data fetch', async () => {
  const deps = setup([status(403), ok()], () => status(500));
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({
    status: 0,
    message: 'no session',
  });
  expect(dataCalls(deps.fetch)).toHaveLength(1);
});

test('403 → re-sign → 503 → 200: three data fetches, one handshake, one backoff', async () => {
  const deps = setup([status(403), status(503), ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(999);
  expect(dataCalls(deps.fetch)).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toHaveLength(3);
  expect(handshakes(deps.fetch)).toHaveLength(1);
});

test('the 403 re-sign takes no budget token', async () => {
  const deps = setup([status(403), ok()], undefined, { budget: { take: () => false } });
  await expect(fetchJson(deps, PATH, S)).resolves.toEqual({ ok: true });
});

test('schema failure → ApiError status 0 "invalid feed", one fetch, no retry', async () => {
  const deps = setup([json({ ok: 'yes' }), ok()]);
  const error = await fetchJson(deps, PATH, S).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 0, message: 'invalid feed' });
  expect(dataCalls(deps.fetch)).toHaveLength(1);
});

test('non-JSON body → ApiError status 0 "invalid feed"', async () => {
  const deps = setup([new Response('<html>', { status: 200 })]);
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({
    status: 0,
    message: 'invalid feed',
  });
});

test('503 then 200 → resolves after one backoff of 1000 ms', async () => {
  const deps = setup([status(503), ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(999);
  expect(dataCalls(deps.fetch)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toHaveLength(2);
});

test('429 Retry-After: 2 → second fetch at 2000 ms, not before', async () => {
  const deps = setup([status(429, { 'Retry-After': '2' }), ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(1999);
  expect(dataCalls(deps.fetch)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toEqual({ ok: true });
});

test('503 Retry-After as HTTP-date 5 s ahead → waits 5000 ms', async () => {
  const date = new Date(NOW + 5000).toUTCString();
  const deps = setup([status(503, { 'Retry-After': date }), ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(4999);
  expect(dataCalls(deps.fetch)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toEqual({ ok: true });
});

test('429 Retry-After: 120 → ApiError 429 after one fetch, no wait', async () => {
  const deps = setup([status(429, { 'Retry-After': '120' }), ok()]);
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({ status: 429 });
  expect(dataCalls(deps.fetch)).toHaveLength(1);
});

test('500 three times → ApiError 500 after three fetches (waits 1000 then 2000 ms at random=1)', async () => {
  const deps = setup([status(500)]);
  const pending = fetchJson(deps, PATH, S).catch((e: unknown) => e);
  await jest.advanceTimersByTimeAsync(1000);
  expect(dataCalls(deps.fetch)).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(1999);
  expect(dataCalls(deps.fetch)).toHaveLength(2);
  await jest.advanceTimersByTimeAsync(1);
  expect(await pending).toMatchObject({ status: 500 });
  expect(dataCalls(deps.fetch)).toHaveLength(3);
});

test('random = 0.5 halves the delay (full jitter)', async () => {
  const deps = setup([status(503), ok()], undefined, { random: () => 0.5 });
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(499);
  expect(dataCalls(deps.fetch)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toEqual({ ok: true });
});

test('network error then 200 → resolves after one backoff', async () => {
  const deps = setup(['network', ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(1000);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toHaveLength(2);
});

test('network error three times → ApiError 0 "network"', async () => {
  const deps = setup(['network']);
  const pending = fetchJson(deps, PATH, S).catch((e: unknown) => e);
  await jest.advanceTimersByTimeAsync(3000);
  expect(await pending).toMatchObject({ status: 0, message: 'network' });
});

test('a hung fetch is aborted at 60 s and retried', async () => {
  const deps = setup(['hang', ok()]);
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(59_999);
  expect(dataCalls(deps.fetch)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1 + 1000);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(dataCalls(deps.fetch)).toHaveLength(2);
});

test('a slow 45 s download on a congested link is not aborted (60 s data timeout)', async () => {
  const slow = new Promise<Answer>((resolve) => setTimeout(() => resolve(ok()), 45_000));
  const deps = setup([]);
  deps.fetch.mockImplementationOnce(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await Promise.race([
      slow,
      new Promise<never>((_, reject) =>
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        ),
      ),
    ]);
    return answer as Response;
  });
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(45_000);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(deps.fetch).toHaveBeenCalledTimes(1);
});

test('404 → ApiError 404, no retry', async () => {
  const deps = setup([status(404), ok()]);
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({ status: 404 });
  expect(dataCalls(deps.fetch)).toHaveLength(1);
});

test('budget exhausted (20 takes in the window) → 503 surfaces after one fetch', async () => {
  const budget = new RetryBudget();
  for (let i = 0; i < 20; i++) expect(budget.take(NOW)).toBe(true);
  const deps = setup([status(503), ok()], undefined, { budget });
  await expect(fetchJson(deps, PATH, S)).rejects.toMatchObject({ status: 503 });
  expect(dataCalls(deps.fetch)).toHaveLength(1);
});

test('a retry takes a budget token', async () => {
  const budget = new RetryBudget(1);
  const deps = setup([status(503), ok()], undefined, { budget });
  const pending = fetchJson(deps, PATH, S);
  await jest.advanceTimersByTimeAsync(1000);
  await expect(pending).resolves.toEqual({ ok: true });
  expect(budget.take(NOW)).toBe(false);
});

test('budget refills: take() is true again 10 minutes after the oldest take', () => {
  const budget = new RetryBudget(2, 600_000);
  expect(budget.take(NOW)).toBe(true);
  expect(budget.take(NOW + 1000)).toBe(true);
  expect(budget.take(NOW + 599_999)).toBe(false);
  expect(budget.take(NOW + 600_000)).toBe(true);
  expect(budget.take(NOW + 600_500)).toBe(false);
  expect(budget.take(NOW + 601_000)).toBe(true);
});

test('base proxy → fetches `${workerUrl}/v1/feeds/latest` with no signature', async () => {
  const deps = makeDeps(() => ok(), { workerUrl: WORKER });
  await expect(fetchJson(deps, 'feeds/latest', S, { base: 'proxy' })).resolves.toEqual({
    ok: true,
  });
  expect(calledUrls(deps.fetch)).toEqual([`${WORKER}/v1/feeds/latest`]);
});

test('base proxy with workerUrl null → ApiError 0 "no worker", no fetch', async () => {
  const deps = makeDeps(() => ok(), { workerUrl: null });
  await expect(fetchJson(deps, 'feeds/latest', S, { base: 'proxy' })).rejects.toMatchObject({
    status: 0,
    message: 'no worker',
  });
  expect(deps.fetch).not.toHaveBeenCalled();
});

test('an ApiError message never contains the signature or a URL', async () => {
  const failures: Answer[][] = [[status(404)], [status(403), status(403)], [json({})]];
  for (const data of failures) {
    const deps = setup(data);
    const error = (await fetchJson(deps, PATH, S).catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).not.toMatch(/https?:|Signature=|Expires=/);
  }
});
