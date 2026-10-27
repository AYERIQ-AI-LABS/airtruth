import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useLocation } from '../hooks/useLocation';
import { usePlaces } from '../store/places';
import { finishOnboarding } from './finish';

/**
 * Start and Skip both end here. `picked=1` says the selected place came from
 * Search during the first run (D5). The root stack's guard then swaps the first
 * run for the tabs (D1), so nothing navigates.
 */
export function useFinish(): () => void {
  const { t } = useTranslation();
  const location = useLocation();
  const { picked } = useLocalSearchParams<{ picked?: string }>();
  return useCallback(() => {
    finishOnboarding({
      location,
      homeName: t('onboarding.home'),
      pickedKey: picked === '1' ? usePlaces.getState().selectedKey : null,
    });
  }, [location, picked, t]);
}
