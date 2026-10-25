import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

export default function PlacesScreen() {
  const { t } = useTranslation();
  return <Screen title={t('tabs.places')} subtitle={t('screens.placeholder')} />;
}
