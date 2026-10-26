// Translation keys are typed from en.json, so `t('tabs.nwo')` fails `tsc` (Task 14, D19).
// Interpolation variables are not checked: en.json is imported as plain strings, so a
// misnamed `{{n}}` still compiles. now.test.tsx renders every Now state and fails if any
// "{{" reaches the screen.
import 'i18next';

import type en from './en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
