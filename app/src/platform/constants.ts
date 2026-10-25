import Constants from 'expo-constants';

/** `expo.extra` from app.json; empty when the manifest has none. */
export const extra: Record<string, unknown> = Constants.expoConfig?.extra ?? {};

/**
 * `expo.version` from app.json: the native version, since Task 22's
 * `runtimeVersion: appVersion` policy ties every update to it (Task 11b D11).
 */
export const APP_VERSION: string | null = Constants.expoConfig?.version ?? null;
