import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useLocation } from '../../src/hooks/useLocation';
import { StepLayout } from '../../src/onboarding/StepLayout';
import { useFinish } from '../../src/onboarding/useFinish';
import { useLocationStore } from '../../src/store/location';
import { usePlaces } from '../../src/store/places';
import { useTheme } from '../../src/theme/useTheme';

/**
 * Step 2 (spec §7.7): why location is needed, Allow, or a city from Search.
 * Coming back from Search moves on only when a place was picked or location
 * was granted there; closing Search with nothing changes nothing (D3).
 */
export default function LocationStep() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const location = useLocation();
  const finish = useFinish();
  const searching = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (!searching.current) return;
      searching.current = false;
      // Read live: the grant may have landed while this screen was under Search.
      if (usePlaces.getState().selectedKey !== null) {
        router.push({ pathname: '/onboarding/alerts', params: { picked: '1' } });
      } else if (useLocationStore.getState().status === 'granted') {
        router.push('/onboarding/alerts');
      }
    }, [router]),
  );

  const allow = async () => {
    // A denial or a late fix still moves on: Now explains a denied location, and
    // finishing saves Home only with a position (D6).
    await location.request();
    router.push('/onboarding/alerts');
  };
  const pickCity = () => {
    searching.current = true;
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
