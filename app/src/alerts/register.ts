import { defaultSyncDeps, syncAlerts, turnAlertsOff, within, type SyncDeps } from './sync';

/** `pending`: the server copy is deleted on a later sync; `reset`: the server refused the id. */
export type UnregisterResult = 'deleted' | 'pending' | 'reset';

/**
 * "Delete my alert registration" (spec §11). Turns the digest and every place
 * alert off, so no sync can register again straight away (Task 18 D13), drops
 * the push token, then syncs, which sends the DELETE. Offline, the DELETE is
 * retried by the next sync (D11). The token goes first, so a server copy still
 * waiting to be deleted no longer reaches this phone (R6), and a re-enable that
 * syncs meanwhile fetches a new token rather than the one being deleted.
 */
export async function unregisterAlerts(deps: Partial<SyncDeps> = {}): Promise<UnregisterResult> {
  const d = { ...defaultSyncDeps, ...deps };
  turnAlertsOff(d);
  d.alerts.getState().patch({ pushToken: null });
  // Best effort and not awaited: offline it may wait for a network, and the
  // DELETE and the note on the row must not wait with it.
  void within(d.notifications.deleteToken(), d.timeoutMs, undefined);
  await syncAlerts(d);
  const { status, registered } = d.alerts.getState();
  if (status === 'reset') return 'reset';
  return registered ? 'pending' : 'deleted';
}
