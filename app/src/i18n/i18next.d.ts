// Translation keys are typed from en.json, so `t('tabs.nwo')` fails `tsc` (Task 14, D19).
import 'i18next';

import type en from './en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
