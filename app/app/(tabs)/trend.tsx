import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

export default function TrendScreen() {
  const { t } = useTranslation();
  return <Screen title={t('tabs.trend')} subtitle={t('screens.placeholder')} />;
}
