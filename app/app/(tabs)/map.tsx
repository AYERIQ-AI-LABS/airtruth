import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

export default function MapScreen() {
  const { t } = useTranslation();
  return <Screen title={t('tabs.map')} subtitle={t('screens.placeholder')} />;
}
