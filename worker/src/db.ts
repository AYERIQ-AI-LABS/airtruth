// Key-value helpers over the `meta` table, and alert registrations.
import { bandIndex, type Place, type Registration } from '@airtruth/aqi';
import { idTag } from './auth';
import { log } from './log';

export async function getMeta(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM meta WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function deleteMeta(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM meta WHERE key = ?').bind(key).run();
}

export async function setMeta(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .bind(key, value)
    .run();
}

/** A registration as the scheduler (Task 9) reads it. */
export interface StoredRegistration {
  installId: string;
  pushToken: string;
  tz: string;
  digestTime: string;
  digestEnabled: boolean;
  /** `bandIndex` of the threshold band: 3 Poor, 4 Very Poor, 5 Severe. */
  thresholdIndex: number;
  places: Place[];
  consentAt: string;
  lastDigestDate: string | null;
  updatedAt: string;
}

export async function getSecretHash(db: D1Database, installId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT secret_hash FROM registrations WHERE install_id = ?')
    .bind(installId)
    .first<{ secret_hash: string }>();
  return row?.secret_hash ?? null;
}

// One statement claims a new id and refuses a wrong secret: the update runs
// only when the stored hash matches, so two first PUTs cannot both win.
// last_digest_date is never set here, so a settings change after the
// daily digest cannot cause a second one that day.
const UPSERT = `
INSERT INTO registrations (install_id, secret_hash, push_token, tz, digest_time, digest_enabled,
  threshold_band, places_json, consent_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(install_id) DO UPDATE SET
  push_token = excluded.push_token, tz = excluded.tz, digest_time = excluded.digest_time,
  digest_enabled = excluded.digest_enabled, threshold_band = excluded.threshold_band,
  places_json = excluded.places_json, consent_at = excluded.consent_at,
  updated_at = excluded.updated_at
WHERE registrations.secret_hash = excluded.secret_hash`;

/** Stores a registration for its owner; 'forbidden' when the id belongs to another secret. */
export async function upsertRegistration(
  db: D1Database,
  installId: string,
  secretHash: string,
  reg: Registration,
  now: Date,
): Promise<'saved' | 'forbidden'> {
  const threshold = bandIndex(reg.thresholdBand);
  const previous = await db
    .prepare('SELECT threshold_band FROM registrations WHERE install_id = ?')
    .bind(installId)
    .first<{ threshold_band: number }>();
  // One phone, one registration. Expo keeps a push token stable per install,
  // so a row left behind by a 403 reset (a lost Keystore secret, Task 19 D10)
  // would push to the same phone twice. The deletes run in the same batch (one
  // transaction) as the upsert, and only while the row is the caller's, so a
  // refused PUT deletes nothing and a failed batch changes nothing.
  const owned = 'EXISTS (SELECT 1 FROM registrations WHERE install_id = ? AND secret_hash = ?)';
  const [result, , replaced] = await db.batch([
    db
      .prepare(UPSERT)
      .bind(
        installId,
        secretHash,
        reg.pushToken,
        reg.tz,
        reg.digestTime,
        reg.digestEnabled ? 1 : 0,
        threshold,
        JSON.stringify(reg.places),
        reg.consentAt,
        now.toISOString(),
      ),
    db
      .prepare(
        `DELETE FROM place_state WHERE install_id IN (SELECT install_id FROM registrations WHERE push_token = ? AND install_id != ?) AND ${owned}`,
      )
      .bind(reg.pushToken, installId, installId, secretHash),
    db
      .prepare(`DELETE FROM registrations WHERE push_token = ? AND install_id != ? AND ${owned}`)
      .bind(reg.pushToken, installId, installId, secretHash),
  ]);
  if (!result || result.meta.changes === 0) return 'forbidden';

  const count = replaced?.meta.changes ?? 0;
  if (count > 0) log('registration_replaced', { id: await idTag(installId), count });

  if (previous && previous.threshold_band !== threshold) {
    // Hysteresis state was judged against the old threshold: start afresh.
    await db.prepare('DELETE FROM place_state WHERE install_id = ?').bind(installId).run();
  } else {
    // Removed places lose their state; kept places keep their hysteresis.
    await db
      .prepare(
        'DELETE FROM place_state WHERE install_id = ? AND place_key NOT IN (SELECT value FROM json_each(?))',
      )
      .bind(installId, JSON.stringify(reg.places.map((p) => p.key)))
      .run();
  }
  return 'saved';
}

export async function deleteRegistration(db: D1Database, installId: string): Promise<void> {
  await db.batch(registrationDeleteStatements(db, installId));
}

interface RegistrationRow {
  install_id: string;
  push_token: string;
  tz: string;
  digest_time: string;
  digest_enabled: number;
  threshold_band: number;
  places_json: string;
  consent_at: string;
  last_digest_date: string | null;
  updated_at: string;
}

/**
 * One page of registrations in `install_id` order. Fullness and the cursor
 * come from the rows fetched, before corrupt ones are skipped, so a corrupt
 * row can never end the paging early.
 */
export async function listRegistrations(
  db: D1Database,
  cursor: string | null = null,
  limit = 500,
): Promise<{ rows: StoredRegistration[]; nextCursor: string | null }> {
  const fetched = (
    await db
      .prepare('SELECT * FROM registrations WHERE install_id > ? ORDER BY install_id LIMIT ?')
      .bind(cursor ?? '', limit)
      .all<RegistrationRow>()
  ).results;
  const rows: StoredRegistration[] = [];
  for (const r of fetched) {
    let places: Place[];
    try {
      places = JSON.parse(r.places_json) as Place[];
      if (!Array.isArray(places)) throw new Error('not an array');
    } catch {
      log('registration_corrupt', { id: await idTag(r.install_id) });
      continue;
    }
    rows.push({
      installId: r.install_id,
      pushToken: r.push_token,
      tz: r.tz,
      digestTime: r.digest_time,
      digestEnabled: r.digest_enabled === 1,
      thresholdIndex: r.threshold_band,
      places,
      consentAt: r.consent_at,
      lastDigestDate: r.last_digest_date,
      updatedAt: r.updated_at,
    });
  }
  const last = fetched.at(-1);
  return { rows, nextCursor: fetched.length === limit && last ? last.install_id : null };
}

/** Deletes registrations not updated since `before`, with their place_state. */
export async function deleteIdleRegistrations(db: D1Database, before: Date): Promise<number> {
  const cutoff = before.toISOString();
  // place_state first: deleting the registrations first would orphan it.
  const [, removed] = await db.batch([
    db
      .prepare(
        'DELETE FROM place_state WHERE install_id IN (SELECT install_id FROM registrations WHERE updated_at < ?)',
      )
      .bind(cutoff),
    db.prepare('DELETE FROM registrations WHERE updated_at < ?').bind(cutoff),
  ]);
  return removed?.meta.changes ?? 0;
}

/** Threshold hysteresis for one place of one install (Task 9). */
export interface PlaceState {
  lastBand: number | null;
  armed: boolean;
  lastPushAt: string | null;
}

/** The place_state rows of a page of installs, in one query: install → place key → state. */
export async function getPlaceStates(
  db: D1Database,
  installIds: readonly string[],
): Promise<Map<string, Map<string, PlaceState>>> {
  const out = new Map<string, Map<string, PlaceState>>();
  if (installIds.length === 0) return out;
  const rows = (
    await db
      .prepare(
        'SELECT install_id, place_key, last_band, armed, last_push_at FROM place_state WHERE install_id IN (SELECT value FROM json_each(?))',
      )
      .bind(JSON.stringify(installIds))
      .all<{
        install_id: string;
        place_key: string;
        last_band: number | null;
        armed: number;
        last_push_at: string | null;
      }>()
  ).results;
  for (const r of rows) {
    let places = out.get(r.install_id);
    if (!places) out.set(r.install_id, (places = new Map()));
    places.set(r.place_key, {
      lastBand: r.last_band,
      armed: r.armed === 1,
      lastPushAt: r.last_push_at,
    });
  }
  return out;
}

/** Marks today's digest sent, as a statement for the scheduler's page batch. */
export function digestSentStatement(
  db: D1Database,
  installId: string,
  date: string,
): D1PreparedStatement {
  return db
    .prepare('UPDATE registrations SET last_digest_date = ? WHERE install_id = ?')
    .bind(date, installId);
}

/**
 * Upserts one place's hysteresis state, but only while the registration still
 * has the place and the threshold the state was judged against. A DELETE or a
 * PUT that lands mid-run clears state (see upsertRegistration), and this write
 * must not put it back.
 */
export function placeStateStatement(
  db: D1Database,
  installId: string,
  placeKey: string,
  thresholdIndex: number,
  state: PlaceState,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO place_state (install_id, place_key, last_band, armed, last_push_at)
SELECT ?, ?, ?, ?, ? WHERE EXISTS (
  SELECT 1 FROM registrations r, json_each(r.places_json) p
  WHERE r.install_id = ? AND r.threshold_band = ? AND json_extract(p.value, '$.key') = ?)
ON CONFLICT(install_id, place_key) DO UPDATE SET
  last_band = excluded.last_band, armed = excluded.armed, last_push_at = excluded.last_push_at`,
    )
    .bind(
      installId,
      placeKey,
      state.lastBand,
      state.armed ? 1 : 0,
      state.lastPushAt,
      installId,
      thresholdIndex,
      placeKey,
    );
}

/** Deletes an install (its place_state first) as statements for a batch. */
export function registrationDeleteStatements(
  db: D1Database,
  installId: string,
): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM place_state WHERE install_id = ?').bind(installId),
    db.prepare('DELETE FROM registrations WHERE install_id = ?').bind(installId),
  ];
}
