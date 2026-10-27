import { forwardRef, type ComponentRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { BAND_COLORS, BAND_TEXT, TOKENS } from '../theme/tokens';
import type { ShareContent } from './content';

/** The image stays legible and keeps its layout at the largest font (D7). */
const MAX_SCALE = 1.3;
/** The footer is the light theme's whatever the app theme, so every image looks the same. */
const FOOTER = TOKENS.light;

/**
 * The share image (spec §7.1; Task 20, D7): the band colour with its text colour,
 * the band named in words, and the attribution baked in. One accessible element,
 * read as the copied text.
 */
export const ShareCard = forwardRef<ComponentRef<typeof View>, { content: ShareContent }>(
  function ShareCard({ content }, ref) {
    const { t } = useTranslation();
    const ink = { color: BAND_TEXT[content.band] };
    const footer = [styles.footerText, { color: FOOTER.muted }];
    return (
      // The captured view is square and opaque, with the rounded card inside it: WhatsApp
      // re-encodes a photo as JPEG, which turns transparent corners black (final review I1).
      <View
        ref={ref}
        testID="share-card"
        // Android drops a view it can flatten, and captureRef then has nothing to draw.
        collapsable={false}
        accessible
        accessibilityLabel={content.text}
        style={[styles.image, { backgroundColor: FOOTER.bg }]}
      >
        <View style={[styles.card, { borderColor: FOOTER.border }]}>
          <View style={[styles.top, { backgroundColor: BAND_COLORS[content.band] }]}>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.subject, ink]}>
              {t('share.subject', { name: content.name, when: content.when })}
            </Text>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.aqi, ink]}>
              {content.aqi}
            </Text>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.band, ink]}>
              {content.bandName}
            </Text>
            {content.partial ? (
              <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.subject, ink]}>
                {t('share.partial')}
              </Text>
            ) : null}
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.headline, ink]}>
              {content.headline}
            </Text>
          </View>
          <View style={[styles.footer, { backgroundColor: FOOTER.surface }]}>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={footer}>
              {t('share.footer')}
            </Text>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={footer}>
              {t('share.data', { networks: content.networks })}
            </Text>
          </View>
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  image: { alignSelf: 'center', padding: 8 },
  card: { width: 320, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  top: { padding: 16, gap: 2 },
  subject: { fontSize: 13 },
  aqi: { fontSize: 48, fontWeight: '800', lineHeight: 54, marginTop: 4 },
  band: { fontSize: 18, fontWeight: '700' },
  headline: { fontSize: 13, marginTop: 6 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  footerText: { fontSize: 11 },
});
