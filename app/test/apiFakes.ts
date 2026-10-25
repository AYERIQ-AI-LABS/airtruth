import { createMMKV } from 'react-native-mmkv';

// Shared fakes for the API tests: a URL-routed fetch that honours abort
// signals, and an ApiDeps with a fixed clock.
import { OAQ_BASE } from '../src/api/config';
import type { ApiDeps } from '../src/api/deps';

export const NOW = Date.parse('2026-10-25T12:00:00Z');
export const NOW_SEC = NOW / 1000;
export const WORKER = 'https://w.example';
export const DAY_SEC = 86_400;

/** What a route answers: a Response, a thrown network error, or a hang until aborted. */
export type Answer = Response | 'network' | 'hang';
export type Route = (url: string, init?: RequestInit) => Answer | Promise<Answer>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function status(code: number, headers: Record<string, string> = {}): Response {
  return new Response('', { status: code, headers });
}

export function fakeFetch(route: Route): jest.Mock & typeof fetch {
  return jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const answer = await route(url, init);
    if (answer === 'network') throw new TypeError('Network request failed');
    if (answer === 'hang') {
      return new Promise<Response>((_, reject) => {
        const abort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener('abort', abort);
      });
    }
    return answer;
  }) as jest.Mock & typeof fetch;
}

/** A signature string as OAQ issues it; `tag` makes each one distinct. */
export function signature(tag: string, expiresAt = NOW_SEC + DAY_SEC): string {
  return `URLPrefix=aHR0cHM6Ly9vYXEubm90Zi5pbi92MS8=&Expires=${expiresAt}&KeyName=prod-key-1&Signature=${tag}`;
}

export function handshakeBody(tag = 'direct', expiresAt = NOW_SEC + DAY_SEC) {
  return { baseUrl: OAQ_BASE, signature: signature(tag, expiresAt) };
}

export function workerBody(tag = 'worker', expiresAt = NOW_SEC + DAY_SEC) {
  return { baseUrl: OAQ_BASE, signature: signature(tag, expiresAt), expiresAt };
}

export function makeDeps(
  route: Route,
  overrides: Partial<ApiDeps> = {},
): ApiDeps & {
  fetch: jest.Mock & typeof fetch;
} {
  return {
    fetch: fakeFetch(route),
    // Under Jest, createMMKV returns MMKV's own in-memory mock, fresh per call.
    store: createMMKV(),
    now: () => NOW,
    random: () => 1,
    budget: { take: () => true },
    workerUrl: WORKER,
    ...overrides,
  } as ApiDeps & { fetch: jest.Mock & typeof fetch };
}

export const calledUrls = (f: jest.Mock): string[] => f.mock.calls.map((c) => String(c[0]));
