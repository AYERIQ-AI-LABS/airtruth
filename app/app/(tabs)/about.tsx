import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

export default function AboutScreen() {
  const { t } = useTranslation();
  return <Screen title={t('tabs.about')} subtitle={t('screens.placeholder')} />;
}
