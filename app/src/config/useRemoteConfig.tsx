// The remote config as React state (Task 11b D8, D9). The provider starts
// from the cache synchronously, so the minimum-version gate is decided on the
// first frame, then checks the worker when due: once after the first frame
// and on every return to the foreground.
import { DEFAULT_REMOTE_CONFIG, isUpdateRequired, type RemoteConfig } from '@airtruth/aqi';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { useApiDeps } from '../api/context';
import { APP_VERSION } from '../platform/constants';
import {
  CONFIG_PUBLIC_KEY,
  initialConfig,
  isRefreshDue,
  loadRemoteConfig,
  readCachedRecord,
  type ConfigDeps,
} from './remote';

export interface RemoteConfigState {
  config: RemoteConfig;
  /** The app is older than `config.minAppVersion` (A4), by the provider's app version. */
  updateRequired: boolean;
}

/** The bundled default outside a provider, so components and tests need none. */
export const RemoteConfigContext = createContext<RemoteConfigState>({
  config: DEFAULT_REMOTE_CONFIG,
  updateRequired: false,
});

export function useRemoteConfig(): RemoteConfig {
  return useContext(RemoteConfigContext).config;
}

/**
 * Whether the update screen must replace the app. The root layout reads this,
 * so the gate and the refresh rate use one app version (first code review, I2).
 */
export function useUpdateRequired(): boolean {
  return useContext(RemoteConfigContext).updateRequired;
}

/** The longest the first check waits for an idle moment. */
const IDLE_TIMEOUT_MS = 5000;

/**
 * Runs `fn` once the JS thread is idle after the first frame (R13), so the
 * fetch and the BigInt-heavy signature check stay off the startup render.
 * InteractionManager is gone in RN 0.88 (plan, P12). Returns a cancel.
 */
function afterFirstFrame(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    // The timeout keeps a busy start from deferring the check forever, and a
    // runtime may lack cancelIdleCallback (first code review, M6).
    const id = requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS });
    return () => {
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id);
    };
  }
  const timer = setTimeout(fn, 0);
  return () => clearTimeout(timer);
}

export function RemoteConfigProvider({
  children,
  publicKey = CONFIG_PUBLIC_KEY,
  appVersion = APP_VERSION,
}: {
  children?: ReactNode;
  publicKey?: string | null;
  appVersion?: string | null;
}) {
  const api = useApiDeps();
  const client = useQueryClient();
  const deps = useMemo<ConfigDeps>(
    () => ({
      fetch: api.fetch,
      store: api.store,
      now: api.now,
      workerUrl: api.workerUrl,
      publicKey,
    }),
    [api, publicKey],
  );
  const [config, setConfig] = useState(() => initialConfig(deps));
  const current = useRef(config);
  const inFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);

  const check = useCallback(() => {
    if (deps.workerUrl === null || inFlight.current !== null) return;
    const blocked = isUpdateRequired(appVersion, current.current.minAppVersion);
    if (!isRefreshDue(readCachedRecord(deps.store), deps.now(), blocked)) return;
    inFlight.current = loadRemoteConfig(deps)
      .then((next) => {
        const prev = current.current;
        // Same content: keep the old object, so consumers do not re-render.
        if (!mounted.current || JSON.stringify(next) === JSON.stringify(prev)) return;
        current.current = next;
        setConfig(next);
      })
      .finally(() => {
        inFlight.current = null;
      });
  }, [deps, appVersion]);

  // A new data path refetches the stations on that path. This runs after the
  // commit, when useAllStations' observer (a child, whose effects run first)
  // already holds the queryFn for the new path. Invalidating straight after
  // setConfig would refetch with the old one (first code review, I1).
  const pathSeen = useRef(config.dataPath);
  useEffect(() => {
    if (pathSeen.current === config.dataPath) return;
    pathSeen.current = config.dataPath;
    void client.invalidateQueries({ queryKey: ['stations'] });
  }, [config.dataPath, client]);

  useEffect(() => {
    mounted.current = true;
    const cancel = afterFirstFrame(check);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      mounted.current = false;
      cancel();
      sub.remove();
    };
  }, [check]);

  const updateRequired = isUpdateRequired(appVersion, config.minAppVersion);
  const value = useMemo(() => ({ config, updateRequired }), [config, updateRequired]);
  return <RemoteConfigContext.Provider value={value}>{children}</RemoteConfigContext.Provider>;
}
