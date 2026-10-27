import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

// The share card's native work: capture, the share sheet and the clipboard (Task 20,
// D12). All three modules support Android and iOS, so there is no Platform branch.

/** The phone has no share sheet (Sharing.isAvailableAsync is false). */
export class ShareUnavailableError extends Error {}

/** A ref to a host View (RN 0.88's View is a function component, so not `View`). */
export type ViewRef = RefObject<ComponentRef<typeof View> | null>;

/** A PNG file of the view at `size` pixels (D8: twice the card's layout size). */
export function captureView(
  ref: ViewRef,
  size: { width: number; height: number },
): Promise<string> {
  return captureRef(ref, { format: 'png', result: 'tmpfile', ...size });
}

/** Opens the share sheet for a PNG file; resolves whether the user shared or dismissed it. */
export async function shareImage(uri: string, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new ShareUnavailableError('sharing unavailable');
  await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle });
}

export async function copyText(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
