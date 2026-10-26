import { useTranslation } from 'react-i18next';

import { Screen } from '../src/components/Screen';

// A placeholder so the Now screen's link resolves until Task 15 builds it (Task 14, D18).
export default function SearchScreen() {
  const { t } = useTranslation();
  return <Screen title={t('placeholders.search')} subtitle={t('screens.placeholder')} />;
}
