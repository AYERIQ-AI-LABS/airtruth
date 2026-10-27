import Constants from 'expo-constants';

/** `extra` from app.config.ts; empty when the manifest has none. */
export const extra: Record<string, unknown> = Constants.expoConfig?.extra ?? {};

/**
 * `version` from app.config.ts: the native version, since Task 22's
 * `runtimeVersion: appVersion` policy ties every update to it (Task 11b D11).
 */
export const APP_VERSION: string | null = Constants.expoConfig?.version ?? null;
