// The one importer of expo-location (Global Constraints). Expo's types stay
// here; the rest of the app sees Fix and Permission.
import {
  Accuracy,
  getCurrentPositionAsync,
  getForegroundPermissionsAsync,
  getLastKnownPositionAsync,
  hasServicesEnabledAsync,
  requestForegroundPermissionsAsync,
  type LocationObject,
  type LocationPermissionResponse,
} from 'expo-location';

export interface Fix {
  lat: number;
  lon: number;
  /** Epoch milliseconds, as the OS stamped the fix. */
  at: number;
}

export interface Permission {
  granted: boolean;
  /** False after a permanent denial: the OS will not show the prompt again. */
  canAskAgain: boolean;
}

export interface LocationPlatform {
  /** The foreground permission, read without prompting. */
  getPermission(): Promise<Permission>;
  /** Shows the foreground permission prompt when the OS still allows it. */
  requestPermission(): Promise<Permission>;
  servicesEnabled(): Promise<boolean>;
  /** The OS's last known fix, or null when it has none younger than `maxAgeMs`. */
  lastKnownFix(maxAgeMs: number): Promise<Fix | null>;
  /** A current fix at balanced accuracy; Android may offer its settings dialog when allowed. */
  currentFix(opts: { allowSettingsDialog: boolean }): Promise<Fix>;
}

const toFix = (p: LocationObject): Fix => ({
  lat: p.coords.latitude,
  lon: p.coords.longitude,
  at: p.timestamp,
});

const toPermission = (r: LocationPermissionResponse): Permission => ({
  granted: r.granted,
  canAskAgain: r.canAskAgain,
});

export const locationPlatform: LocationPlatform = {
  getPermission: async () => toPermission(await getForegroundPermissionsAsync()),
  requestPermission: async () => toPermission(await requestForegroundPermissionsAsync()),
  servicesEnabled: () => hasServicesEnabledAsync(),
  lastKnownFix: async (maxAgeMs) => {
    const p = await getLastKnownPositionAsync({ maxAge: maxAgeMs });
    return p === null ? null : toFix(p);
  },
  // No timeout option exists (Task 13, P1): the store races this against its timer.
  currentFix: async ({ allowSettingsDialog }) =>
    toFix(
      await getCurrentPositionAsync({
        accuracy: Accuracy.Balanced,
        mayShowUserSettingsDialog: allowSettingsDialog,
      }),
    ),
};
