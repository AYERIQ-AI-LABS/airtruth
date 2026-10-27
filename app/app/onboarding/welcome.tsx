import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Logo } from '../../src/onboarding/Logo';
import { StepLayout } from '../../src/onboarding/StepLayout';

/** Step 1 (spec §7.7): what AirTruth is, with the OAQ attribution from the start. */
export default function WelcomeStep() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <StepLayout
      step={1}
      art={<Logo />}
      title={t('onboarding.welcome.title')}
      body={[t('onboarding.welcome.body'), t('onboarding.welcome.attribution')]}
      primary={{
        label: t('onboarding.welcome.continue'),
        onPress: () => router.push('/onboarding/location'),
      }}
    />
  );
}
