import Ionicons from '@expo/vector-icons/Ionicons';
import { GROUPS } from '@airtruth/aqi';
import { useTranslation } from 'react-i18next';

import { RadioRow } from '../../src/components/Sheet';
import { StepLayout } from '../../src/onboarding/StepLayout';
import { useFinish } from '../../src/onboarding/useFinish';
import { useSettings } from '../../src/store/settings';
import { useTheme } from '../../src/theme/useTheme';

/**
 * Step 4 (spec §7.7): who the advice is for, General by default; the choice is
 * the saved default for Now and the alerts. Start finishes the first run.
 */
export default function GroupStep() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const finish = useFinish();
  const group = useSettings((s) => s.group);
  return (
    <StepLayout
      step={4}
      art={<Ionicons name="people-outline" size={64} color={colors.text} />}
      title={t('onboarding.group.title')}
      body={[t('onboarding.group.body')]}
      primary={{ label: t('onboarding.group.start'), onPress: finish }}
      onSkip={finish}
    >
      {GROUPS.map((g) => (
        <RadioRow
          key={g}
          label={t(`groups.${g}`)}
          selected={g === group}
          onPress={() => useSettings.getState().set('group', g)}
        />
      ))}
    </StepLayout>
  );
}
