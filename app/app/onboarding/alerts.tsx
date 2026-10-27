import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { requestNotificationPermission } from '../../src/alerts/permissions';
import { Row } from '../../src/components/Row';
import { TimePicker } from '../../src/components/TimePicker';
import { digestTimeText } from '../../src/format';
import { StepLayout } from '../../src/onboarding/StepLayout';
import { useFinish } from '../../src/onboarding/useFinish';
import { useSettings } from '../../src/store/settings';
import { useTheme } from '../../src/theme/useTheme';

/**
 * Step 3 (spec §7.7): the morning digest, its time (7:30 by default), Turn on
 * or Not now. A refused permission leaves the digest off and still moves on,
 * without asking again (D5).
 */
export default function AlertsStep() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { picked } = useLocalSearchParams<{ picked?: string }>();
  const finish = useFinish();
  const digestTime = useSettings((s) => s.digestTime);
  const [picking, setPicking] = useState(false);
  // A second tap while the prompt is open asks nothing more (final review M1).
  const busy = useRef(false);

  // A Search pick rides along to Group, which hands it to finishOnboarding (D5).
  const next = () =>
    router.push({ pathname: '/onboarding/group', params: picked === undefined ? {} : { picked } });
  const turnOn = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const granted = await requestNotificationPermission();
      useSettings.getState().set('digestEnabled', granted);
      // Skip may have finished the first run meanwhile.
      if (!useSettings.getState().onboarded) next();
    } finally {
      busy.current = false;
    }
  };
  const notNow = () => {
    useSettings.getState().set('digestEnabled', false);
    next();
  };

  return (
    <StepLayout
      step={3}
      art={<Ionicons name="notifications-outline" size={64} color={colors.text} />}
      title={t('onboarding.alerts.title')}
      body={[t('onboarding.alerts.body')]}
      primary={{ label: t('onboarding.alerts.turnOn'), onPress: () => void turnOn() }}
      secondary={{ label: t('onboarding.alerts.notNow'), onPress: notNow }}
      onSkip={finish}
    >
      <Row
        label={t('onboarding.alerts.sendAt')}
        value={digestTimeText(t, digestTime)}
        onPress={() => setPicking(true)}
      />
      <TimePicker
        visible={picking}
        title={t('onboarding.alerts.sendAt')}
        value={digestTime}
        onSelect={(v) => useSettings.getState().set('digestTime', v)}
        onClose={() => setPicking(false)}
      />
    </StepLayout>
  );
}
