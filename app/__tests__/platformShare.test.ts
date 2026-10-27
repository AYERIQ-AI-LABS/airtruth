import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { captureView, copyText, shareImage, ShareUnavailableError } from '../src/platform/share';

// Task 20, D12: the wrapper over the three native modules, imported unmocked.
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn() }));

const sharing = jest.mocked(Sharing);
const clipboard = jest.mocked(Clipboard);

afterEach(() => {
  jest.clearAllMocks();
});

test('shareImage refuses when the phone cannot share', async () => {
  sharing.isAvailableAsync.mockResolvedValue(false);
  await expect(shareImage('file:///x.png', 'Share')).rejects.toBeInstanceOf(ShareUnavailableError);
  expect(sharing.shareAsync).not.toHaveBeenCalled();
});

test('shareImage opens the share sheet with a PNG', async () => {
  sharing.isAvailableAsync.mockResolvedValue(true);
  sharing.shareAsync.mockResolvedValue(undefined);
  await shareImage('file:///x.png', 'Share');
  expect(sharing.shareAsync).toHaveBeenCalledWith('file:///x.png', {
    mimeType: 'image/png',
    UTI: 'public.png',
    dialogTitle: 'Share',
  });
});

test('copyText puts the text on the clipboard', async () => {
  clipboard.setStringAsync.mockResolvedValue(true);
  await copyText('hi');
  expect(clipboard.setStringAsync).toHaveBeenCalledWith('hi');
});

test('captureView captures a PNG file at the phone resolution', async () => {
  jest.mocked(captureRef).mockResolvedValue('file:///card.png');
  const ref = { current: null };
  await expect(captureView(ref)).resolves.toBe('file:///card.png');
  // The recipient sees the file name, so it is ours, not view-shot's
  // "ReactNative-snapshot-image…" (owner, device check 27 October). Android only;
  // iOS names the file with a random UUID.
  expect(captureRef).toHaveBeenCalledWith(ref, {
    format: 'png',
    result: 'tmpfile',
    fileName: 'AirTruth-AQI-',
  });
});
