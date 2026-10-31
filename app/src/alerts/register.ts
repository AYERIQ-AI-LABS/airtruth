import { defaultSyncDeps, syncAlerts, turnAlertsOff, type SyncDeps } from './sync';

/** `pending`: the server copy is deleted on a later sync; `reset`: the server refused the id. */
export type UnregisterResult = 'deleted' | 'pending' | 'reset';

/**
 * "Delete my alert registration" (spec §11). Turns the digest and every place
 * alert off, so no sync can register again straight away (Task 18 D13), then
 * syncs, which sends the DELETE. Offline, the DELETE is retried by the next
 * sync (D11). The push token is dropped either way, so a server copy still
 * waiting to be deleted no longer reaches this phone (R6).
 */
export async function unregisterAlerts(deps: Partial<SyncDeps> = {}): Promise<UnregisterResult> {
  const d = { ...defaultSyncDeps, ...deps };
  turnAlertsOff(d);
  await syncAlerts(d);
  await d.notifications.deleteToken();
  d.alerts.getState().patch({ pushToken: null });
  const { status, registered } = d.alerts.getState();
  if (status === 'reset') return 'reset';
  return registered ? 'pending' : 'deleted';
}
