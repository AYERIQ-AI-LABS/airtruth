// Checks the permissions a built APK declares against the list below. Libraries
// add permissions through their own manifests, so app.config.ts cannot show the
// final set; only the merged manifest in the APK can. smoke.yml runs it:
//   aapt2 dump permissions app.apk > permissions.txt
//   node scripts/apk-permissions.mjs permissions.txt
// To allow a new permission, add it here with its reason, and check the Play
// listing and the privacy policy still hold (docs/store/play-listing.md).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Every permission the release build may declare, sorted. */
export const ALLOWED_PERMISSIONS = [
  // Nearest monitor; asked for at run time (expo-location).
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  // Online or offline (NetInfo), and the network itself.
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.INTERNET',
  // Alerts and the digest; asked for at run time (expo-notifications).
  'android.permission.POST_NOTIFICATIONS',
  // Notification vibration.
  'android.permission.VIBRATE',
  // Firebase Cloud Messaging delivers the pushes.
  'android.permission.WAKE_LOCK',
  'com.google.android.c2dm.permission.RECEIVE',
  // AndroidX's own signature permission; it guards the app's internal receivers.
  'in.ayeriq.airtruth.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
];

/** The permission names in `aapt2 dump permissions` output, unique and sorted. */
export function parsePermissions(dump) {
  const names = [...dump.matchAll(/^uses-permission(?:-sdk-23)?: name='([^']+)'/gm)].map(
    (m) => m[1],
  );
  if (names.length === 0) throw new Error('The dump has no uses-permission line.');
  return [...new Set(names)].sort();
}

/** What `found` has beyond the allowed list, and what it lacks. */
export function checkPermissions(found, allowed = ALLOWED_PERMISSIONS) {
  return {
    unexpected: found.filter((p) => !allowed.includes(p)),
    missing: allowed.filter((p) => !found.includes(p)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/apk-permissions.mjs <aapt2 dump permissions output>');
    process.exit(2);
  }
  const { unexpected, missing } = checkPermissions(parsePermissions(readFileSync(file, 'utf8')));
  for (const p of unexpected) console.error(`Not allowed: ${p}`);
  for (const p of missing) console.error(`Missing: ${p}`);
  if (unexpected.length > 0 || missing.length > 0) {
    console.error(
      'Block an unused permission in app/app.config.ts (android.blockedPermissions), or allow a needed one in scripts/apk-permissions.mjs.',
    );
    process.exit(1);
  }
  console.log(`The APK declares the ${ALLOWED_PERMISSIONS.length} allowed permissions.`);
}
