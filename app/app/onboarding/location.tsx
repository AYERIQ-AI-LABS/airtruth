import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

// A placeholder until Task 18's Task 4 builds the step.
export default function LocationStep() {
  const { t } = useTranslation();
  return <Screen title={t('onboarding.location.title')} />;
}
