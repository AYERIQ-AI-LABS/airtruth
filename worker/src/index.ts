// The worker's HTTP app. Every route lives under the /v1 sub-app (A6).
import { InstallIdSchema, ProviderId, RegistrationSchema } from '@airtruth/aqi';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { bearerSecret, idTag, sameHash, sha256Hex } from './auth';
import { deleteRegistration, getSecretHash, upsertRegistration } from './db';
import type { Env } from './env';
import { readStations, refreshFeeds, stationAqi } from './oaq';
import { runScheduled } from './scheduler';
import { getSession, isFresh, REFRESH_MARGIN_SECONDS, SessionUnavailableError } from './session';
import { withCronLock } from './lock';
import { ConfigKeyError, readConfigBody, signConfig } from './config';
import { FEEDS_CACHE_CONTROL, feedsLatestBody } from './feeds';
import { healthReport } from './health';
import { log } from './log';
import { metric, routeLabel } from './metrics';
import { rateLimit } from './ratelimit';
import { checkReceipts } from './receipts';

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

  // Rate limits (S2), registered before the routes so they run first: a
  // limited request costs no D1 call, and a PUT body is never read.
  v1.use('/alerts/*', rateLimit('RL_ALERTS'));
  for (const path of ['/session', '/aqi/*', '/feeds/*', '/config', '/health']) {
    v1.use(path, rateLimit('RL_READ'));
  }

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

  // The proxy feed (A1). Refreshes when due, like /aqi, then splices the
  // cached rows without parsing them.
  v1.get('/feeds/latest', async (c) => {
    await refreshFeeds(c.env, doFetch, now());
    const body = await feedsLatestBody(c.env.DB);
    if (body === null) return c.json({ error: 'upstream' }, 502, NO_STORE);
    return c.body(body, 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': FEEDS_CACHE_CONTROL,
    });
  });

  // Health (R2): D1 reachable, feeds and cron at most 30 minutes old.
  v1.get('/health', async (c) => {
    const { status, body } = await healthReport(c.env.DB, now());
    return c.json(body, status, NO_STORE);
  });

  // Signed remote config (A3). Nothing is served unless the stored text is
  // valid and signed; the app keeps its last good config meanwhile.
  v1.get('/config', async (c) => {
    const unavailable = () => c.json({ error: 'config unavailable' }, 503, NO_STORE);
    if (!c.env.CONFIG_SIGNING_KEY) {
      log('config_key_missing');
      return unavailable();
    }
    const body = await readConfigBody(c.env.DB);
    if (body === null) return unavailable();
    let signature: string;
    try {
      signature = await signConfig(body, c.env.CONFIG_SIGNING_KEY);
    } catch (e) {
      if (!(e instanceof ConfigKeyError)) throw e;
      log('config_key_invalid');
      return unavailable();
    }
    return c.body(body, 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Config-Signature': signature,
    });
  });

  // Alert registration (S1). Checks run in this order: the id, the bearer,
  // the owner, then the body, so a stranger learns nothing from validation.
  // Only the size limit comes first, and it reveals nothing.
  interface Owner {
    id: string;
    tag: string;
    hash: string;
    stored: string | null;
  }
  const owner = async (c: Context<{ Bindings: Env }>): Promise<Owner | Response> => {
    const id = InstallIdSchema.safeParse(c.req.param('installId'));
    if (!id.success) return c.json({ error: 'invalid install id' }, 400, NO_STORE);
    const secret = bearerSecret(c.req.header('Authorization'));
    if (secret === null) {
      return c.json({ error: 'unauthorized' }, 401, { ...NO_STORE, 'WWW-Authenticate': 'Bearer' });
    }
    const hash = await sha256Hex(secret);
    const stored = await getSecretHash(c.env.DB, id.data);
    return { id: id.data, tag: await idTag(id.data), hash, stored };
  };
  const forbidden = (c: Context<{ Bindings: Env }>, tag: string) => {
    log('registration_forbidden', { id: tag });
    return c.json({ error: 'forbidden' }, 403, NO_STORE);
  };

  v1.put(
    '/alerts/:installId',
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (c) => c.json({ error: 'too large' }, 413, NO_STORE),
    }),
    async (c) => {
      const o = await owner(c);
      if (o instanceof Response) return o;
      if (o.stored !== null && !sameHash(o.stored, o.hash)) return forbidden(c, o.tag);
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: 'invalid json' }, 400, NO_STORE);
      }
      const reg = RegistrationSchema.safeParse(body);
      if (!reg.success) {
        return c.json({ error: 'invalid registration', issues: reg.error.issues }, 400, NO_STORE);
      }
      // The upsert re-checks ownership, which settles two first PUTs racing.
      if ((await upsertRegistration(c.env.DB, o.id, o.hash, reg.data, now())) === 'forbidden') {
        return forbidden(c, o.tag);
      }
      log('registration_saved', { id: o.tag, places: reg.data.places.length });
      return c.body(null, 204, NO_STORE);
    },
  );

  v1.delete('/alerts/:installId', async (c) => {
    const o = await owner(c);
    if (o instanceof Response) return o;
    // Unknown ids are already deleted, whatever the secret.
    if (o.stored === null) return c.body(null, 204, NO_STORE);
    if (!sameHash(o.stored, o.hash)) return forbidden(c, o.tag);
    await deleteRegistration(c.env.DB, o.id);
    log('registration_deleted', { id: o.tag });
    return c.body(null, 204, NO_STORE);
  });

  const app = new Hono<{ Bindings: Env }>();
  // One request metric per request (O2), outermost so 429s and 500s count.
  // The route is a fixed label: a path can carry an install id.
  app.use('*', async (c, next) => {
    const startedAt = Date.now();
    await next();
    metric(
      c.env,
      'request',
      { route: routeLabel(c.req.path), status: String(c.res.status) },
      1,
      Date.now() - startedAt,
    );
  });
  app.route('/v1', v1);
  app.onError((err, c) => {
    // The name only: a message may carry a URL, a key or a query.
    log('unhandled_error', { name: err.name });
    return c.json({ error: 'internal' }, 500, NO_STORE);
  });
  return app;
}

/** The 15-minute cron trigger (`wrangler.toml` `[triggers]`), with `fetch` injectable like the routes. */
export function createScheduled(deps: AppDeps = {}): ExportedHandlerScheduledHandler<Env> {
  // A local binding, as in createApp: workerd rejects fetch called as a method.
  const doFetch = deps.fetch ?? fetch;
  return (controller, env, ctx) => {
    const now = new Date(controller.scheduledTime);
    ctx.waitUntil(
      withCronLock(env.DB, now, async () => {
        // Receipts first, and never in the way of the run itself.
        await checkReceipts(env, now, doFetch).catch((err: unknown) => {
          log('receipts_failed', { name: err instanceof Error ? err.name : 'unknown' });
        });
        await runScheduled(env, now, doFetch);
      }).then(
        () => undefined,
        (err: unknown) => {
          // The name only: a message may carry a URL or a token.
          log('cron_failed', { name: err instanceof Error ? err.name : 'unknown' });
        },
      ),
    );
  };
}

export default {
  fetch: createApp().fetch,
  scheduled: createScheduled(),
} satisfies ExportedHandler<Env>;
