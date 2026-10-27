import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useLocation } from '../../src/hooks/useLocation';
import { StepLayout } from '../../src/onboarding/StepLayout';
import { useFinish } from '../../src/onboarding/useFinish';
import { locationAllowed, useLocationStore } from '../../src/store/location';
import { usePlaces } from '../../src/store/places';
import { useSettings } from '../../src/store/settings';
import { useTheme } from '../../src/theme/useTheme';

/** What Search could change, read as "Pick a city instead" opens it. */
interface BeforeSearch {
  selectedKey: string | null;
  allowed: boolean;
}

const nowState = (): BeforeSearch => ({
  selectedKey: usePlaces.getState().selectedKey,
  allowed: locationAllowed(useLocationStore.getState()),
});

/**
 * Step 2 (spec §7.7): why location is needed, Allow, or a city from Search.
 * Coming back from Search moves on only when Search changed something: a new
 * place selected (passed on as picked=1), or the current location chosen. An
 * upgrading install already has a selection or a grant, so closing Search
 * with nothing changes nothing (D3; final review I1).
 */
export default function LocationStep() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const location = useLocation();
  const finish = useFinish();
  const before = useRef<BeforeSearch | null>(null);
  // A second tap while the prompt is open pushes nothing more (final review M1).
  const busy = useRef(false);

  useFocusEffect(
    useCallback(() => {
      const was = before.current;
      if (was === null) return;
      before.current = null;
      // Read live: the change may have landed while this screen was under Search.
      const now = nowState();
      if (now.selectedKey !== null && now.selectedKey !== was.selectedKey) {
        router.push({ pathname: '/onboarding/alerts', params: { picked: '1' } });
      } else if (
        now.selectedKey === null &&
        now.allowed &&
        (was.selectedKey !== null || !was.allowed)
      ) {
        router.push('/onboarding/alerts');
      }
    }, [router]),
  );

  const allow = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // A denial or a late fix still moves on: Now explains a denied location, and
      // finishing saves Home only with a position (D6).
      await location.request();
      // Skip may have finished the first run meanwhile.
      if (!useSettings.getState().onboarded) router.push('/onboarding/alerts');
    } finally {
      busy.current = false;
    }
  };
  const pickCity = () => {
    before.current = nowState();
    router.push('/search');
  };

  return (
    <StepLayout
      step={2}
      art={<Ionicons name="location-outline" size={64} color={colors.text} />}
      title={t('onboarding.location.title')}
      body={[t('onboarding.location.body'), t('onboarding.location.tip')]}
      primary={{ label: t('onboarding.location.allow'), onPress: () => void allow() }}
      secondary={{ label: t('onboarding.location.pickCity'), onPress: pickCity }}
      onSkip={finish}
    />
  );
}
