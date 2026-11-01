import nativeFile from '../src/data/native-licenses.json';
import npmFile from '../src/data/licenses.json';
import { LICENCE_SECTIONS, licenceText, type NativeEntry } from '../src/licenses/data';

// Task 21b, Task 2: the native Android libraries that Gradle brings in, which the
// npm walk cannot see (D2). Each entry names the npm wrapper that brings it, at
// the version installed, so a wrapper bump fails here until the entry is rechecked.
const native = nativeFile.packages as NativeEntry[];

test('every native entry names a wrapper at its installed version', () => {
  expect(native.length).toBeGreaterThan(0);
  for (const entry of native) {
    const installed = npmFile.packages.find((p) => p.name === entry.via.package);
    expect({ library: entry.name, wrapper: installed?.version }).toEqual({
      library: entry.name,
      wrapper: entry.via.version,
    });
  }
});

test('covers the libraries that need notices', () => {
  const names = native.map((e) => e.name);
  for (const required of [
    'MapLibre Native for Android',
    'OkHttp',
    'Firebase Cloud Messaging',
    'AndroidX',
    'MMKV',
    // expo-secure-store's Android code (Task 19).
    'AndroidX Biometric',
  ]) {
    expect(names.some((n) => n.startsWith(required))).toBe(true);
  }
});

test('every text key resolves, in both files', () => {
  for (const section of LICENCE_SECTIONS) {
    for (const entry of section.entries) {
      if (entry.text !== null) expect(licenceText(entry)).toEqual(expect.any(String));
    }
  }
  for (const entry of native) expect(entry.text).not.toBeNull();
});

test('the real list is whole: native first, then every npm package', () => {
  expect(LICENCE_SECTIONS.map((s) => s.key)).toEqual(['native', 'npm']);
  expect(LICENCE_SECTIONS[1]?.entries.length).toBeGreaterThanOrEqual(400);
});
