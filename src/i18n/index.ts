import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { arTranslations } from './locales/ar';
import { enTranslations } from './locales/en';
import { extractLanguageFromPath } from '../lib/i18nHelpers';
import type { AppLanguage } from '../types';

function detectInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'ar';
  try {
    const pathInfo = extractLanguageFromPath(window.location.pathname);
    if (pathInfo.lang === 'en' || pathInfo.lang === 'ar') {
      return pathInfo.lang;
    }
    const queryLang = new URLSearchParams(window.location.search).get('lang');
    if (queryLang === 'en' || queryLang === 'ar') {
      return queryLang;
    }
    const stored = window.localStorage.getItem('flora_lang');
    if (stored === 'en' || stored === 'ar') {
      return stored;
    }
  } catch {
    // Fallback to Arabic default
  }
  return 'ar';
}

const initialLanguage = detectInitialLanguage();

i18n.use(initReactI18next).init({
  resources: {
    ar: { translation: arTranslations },
    en: { translation: enTranslations }
  },
  lng: initialLanguage,
  fallbackLng: 'ar',
  interpolation: {
    escapeValue: false
  },
  returnNull: false
});

export default i18n;
