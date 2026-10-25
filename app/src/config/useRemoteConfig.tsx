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
  readCachedConfig,
  type ConfigDeps,
} from './remote';

/** The bundled default outside a provider, so components and tests need none. */
export const RemoteConfigContext = createContext<RemoteConfig>(DEFAULT_REMOTE_CONFIG);

export function useRemoteConfig(): RemoteConfig {
  return useContext(RemoteConfigContext);
}

/**
 * Runs `fn` once the JS thread is idle after the first frame (R13), so the
 * fetch and the BigInt-heavy signature check stay off the startup render.
 * InteractionManager is gone in RN 0.88 (plan, P12). Returns a cancel.
 */
function afterFirstFrame(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn);
    return () => cancelIdleCallback(id);
  }
  const timer = setTimeout(fn, 0);
  return () => clearTimeout(timer);
}

export function RemoteConfigProvider({
  children,
  publicKey = CONFIG_PUBLIC_KEY,
  appVersion = APP_VERSION,
}: {
  children: ReactNode;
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
    if (!isRefreshDue(readCachedConfig(deps.store), deps.now(), blocked)) return;
    inFlight.current = loadRemoteConfig(deps)
      .then((next) => {
        const prev = current.current;
        // Same content: keep the old object, so consumers do not re-render.
        if (!mounted.current || JSON.stringify(next) === JSON.stringify(prev)) return;
        current.current = next;
        setConfig(next);
        if (next.dataPath !== prev.dataPath) {
          void client.invalidateQueries({ queryKey: ['stations'] });
        }
      })
      .finally(() => {
        inFlight.current = null;
      });
  }, [deps, appVersion, client]);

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

  return <RemoteConfigContext.Provider value={config}>{children}</RemoteConfigContext.Provider>;
}
