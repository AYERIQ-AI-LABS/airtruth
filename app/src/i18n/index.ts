import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en.json';

// Initialised synchronously at import, so the first render is never untranslated.
// English only for now (spec §13); Task 18 adds the language setting.
void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en: { translation: en } },
  initAsync: false,
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
