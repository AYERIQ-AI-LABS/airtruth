// Per-IP abuse ceilings (S2) with the Workers Rate Limiting binding. Counts
// are per Cloudflare location and eventually consistent, and Indian carriers
// put many users behind one CGNAT address, so these are ceilings against
// abuse, not per-user quotas (docs/governance/cloudflare-rate-limits.md).
import type { MiddlewareHandler } from 'hono';
import type { Env } from './env';
import { log } from './log';
import { metric, routeLabel } from './metrics';

export const RETRY_AFTER_SECONDS = 60;

/**
 * Refuses a request over the binding's limit with 429 before any handler
 * work (and before a PUT body is read). Keyed by CF-Connecting-IP, or
 * "unknown" when it is absent, so such requests share one bucket. Without
 * the binding (tests, and a missing wrangler.toml entry, which a test
 * guards), or when the binding itself fails, it lets everything through.
 */
export function rateLimit(binding: 'RL_ALERTS' | 'RL_READ'): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const limiter = c.env[binding];
    if (limiter) {
      const key = c.req.header('CF-Connecting-IP') ?? 'unknown';
      let success = true;
      try {
        ({ success } = await limiter.limit({ key }));
      } catch {
        // An abuse ceiling fails open: a limiter outage must not become an
        // outage of every route.
        log('rate_limit_error');
      }
      if (!success) {
        metric(c.env, 'rate_limited', { route: routeLabel(c.req.path) });
        return c.json({ error: 'rate_limited' }, 429, {
          'Cache-Control': 'no-store',
          'Retry-After': String(RETRY_AFTER_SECONDS),
        });
      }
    }
    await next();
  };
}
