import { useTranslation } from 'react-i18next';

import { Screen } from '../../src/components/Screen';

export default function NowScreen() {
  const { t } = useTranslation();
  return <Screen title={t('tabs.now')} subtitle={t('screens.placeholder')} />;
}
