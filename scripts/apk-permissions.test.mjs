// Tests for the declared-permissions guard. Run: node --test scripts/apk-permissions.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ALLOWED_PERMISSIONS, checkPermissions, parsePermissions } from './apk-permissions.mjs';

const DUMP = `package: in.ayeriq.airtruth
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.READ_EXTERNAL_STORAGE' maxSdkVersion='32'
uses-permission-sdk-23: name='android.permission.CAMERA'
permission: in.ayeriq.airtruth.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
uses-permission: name='android.permission.INTERNET'
`;

test('parsePermissions reads every uses-permission line once, sorted', () => {
  assert.deepEqual(parsePermissions(DUMP), [
    'android.permission.CAMERA',
    'android.permission.INTERNET',
    'android.permission.READ_EXTERNAL_STORAGE',
  ]);
});

test('parsePermissions throws when the dump names no permission', () => {
  assert.throws(() => parsePermissions('package: x\n'), /no uses-permission/);
});

test('the allowed set passes', () => {
  assert.deepEqual(checkPermissions(ALLOWED_PERMISSIONS), { unexpected: [], missing: [] });
});

test('a new permission is unexpected and a lost one is missing', () => {
  const found = [...ALLOWED_PERMISSIONS.slice(1), 'android.permission.SYSTEM_ALERT_WINDOW'];
  assert.deepEqual(checkPermissions(found), {
    unexpected: ['android.permission.SYSTEM_ALERT_WINDOW'],
    missing: [ALLOWED_PERMISSIONS[0]],
  });
});

// The listing and the About screen promise two permissions that the user is asked for.
test('the only runtime permissions allowed are location and notifications', () => {
  const runtime = ALLOWED_PERMISSIONS.filter((p) =>
    /LOCATION|POST_NOTIFICATIONS|STORAGE|CAMERA|RECORD_AUDIO|CONTACTS|BLUETOOTH|MEDIA|PHONE|SMS|CALENDAR|SENSORS|ACTIVITY_RECOGNITION|NEARBY/.test(
      p,
    ),
  );
  assert.deepEqual(runtime, [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
  ]);
});
