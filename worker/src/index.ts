// The worker's HTTP app. Every route lives under the /v1 sub-app (A6).
import { ProviderId } from '@airtruth/aqi';
import { Hono } from 'hono';
import type { Env } from './env';
import { readStations, refreshFeeds, stationAqi } from './oaq';
import { getSession, isFresh, REFRESH_MARGIN_SECONDS, SessionUnavailableError } from './session';

export interface AppDeps {
  fetch?: typeof fetch;
  now?: () => Date;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export function createApp(deps: AppDeps = {}): Hono<{ Bindings: Env }> {
  // Called through a local binding: in workerd, calling fetch as a method of
  // another object (deps.fetch(...)) throws "Illegal invocation".
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());

  const v1 = new Hono<{ Bindings: Env }>();

  // A session inside its last 30 minutes is never handed out: the app would
  // treat it as due for refresh and ask again on every fetch. It takes the
  // keyless handshake on a 502 instead.
  v1.get('/session', async (c) => {
    const t = now();
    try {
      const session = await getSession(c.env, doFetch, t);
      if (isFresh(session, t)) {
        const { baseUrl, signature, expiresAt } = session;
        // No cache may keep it past the point where it stops being fresh.
        const freshFor = expiresAt - Math.floor(t.getTime() / 1000) - REFRESH_MARGIN_SECONDS;
        return c.json({ baseUrl, signature, expiresAt }, 200, {
          'Cache-Control': `public, max-age=${Math.min(300, freshFor)}`,
        });
      }
    } catch (e) {
      if (!(e instanceof SessionUnavailableError)) throw e;
    }
    return c.json({ error: 'upstream' }, 502, NO_STORE);
  });

  // The widgets' read path (spec §7.10). It refreshes the feeds when due, so
  // it works without the cron; only the one provider row it needs is parsed.
  v1.get('/aqi/:provider/:stationId', async (c) => {
    const provider = ProviderId.safeParse(c.req.param('provider'));
    if (!provider.success) return c.json({ error: 'unknown station' }, 404, NO_STORE);
    const t = now();
    await refreshFeeds(c.env, doFetch, t);
    const stations = await readStations(c.env.DB, provider.data);
    // No row at all: the worker cannot tell whether the station exists.
    if (stations === null) return c.json({ error: 'upstream' }, 502, NO_STORE);
    const id = c.req.param('stationId');
    const station = stations.find((s) => s.id === id);
    if (!station) return c.json({ error: 'unknown station' }, 404, NO_STORE);
    return c.json(stationAqi(station, t), 200, { 'Cache-Control': 'public, max-age=300' });
  });

  const app = new Hono<{ Bindings: Env }>();
  app.route('/v1', v1);
  app.onError((err, c) => {
    // The name only: a message may carry a URL, a key or a query.
    console.log(JSON.stringify({ event: 'unhandled_error', name: err.name }));
    return c.json({ error: 'internal' }, 500, NO_STORE);
  });
  return app;
}

export default createApp();
