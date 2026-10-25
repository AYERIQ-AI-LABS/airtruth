import Constants from 'expo-constants';

/** `expo.extra` from app.json; empty when the manifest has none. */
export const extra: Record<string, unknown> = Constants.expoConfig?.extra ?? {};
