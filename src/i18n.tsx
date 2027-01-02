import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type AppLanguage = 'de' | 'en';

export const LANGUAGE_STORAGE_KEY = 'ba_language_v1';

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted environments
  }
  return null;
}

export function normalizeLanguageCode(
  raw: string | null | undefined
): AppLanguage | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'de' || norm.startsWith('de-') || norm.startsWith('de_')) {
    return 'de';
  }
  if (norm === 'en' || norm.startsWith('en-') || norm.startsWith('en_')) {
    return 'en';
  }
  return null;
}

/**
 * Determine initial language:
 * 1. Explicit URL query override (?lang=de or ?lang=en)
 * 2. Saved user preference in localStorage
 * 3. Browser language preference (auto-detects German locales such as de-AT, de-DE, de-CH)
 * 4. Default to English for non-German locales
 */
export function detectInitialLanguage(options?: {
  search?: string;
  stored?: string | null;
  navigatorLanguages?: readonly string[] | null;
  navigatorLanguage?: string | null;
}): AppLanguage {
  const searchStr =
    options?.search !== undefined
      ? options.search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';
  if (searchStr) {
    try {
      const qs = new URLSearchParams(searchStr);
      const fromUrl = normalizeLanguageCode(qs.get('lang'));
      if (fromUrl) return fromUrl;
    } catch {
      // Ignore malformed search string
    }
  }

  const stored =
    options?.stored !== undefined
      ? options.stored
      : getStorage()?.getItem(LANGUAGE_STORAGE_KEY);
  const fromStore = normalizeLanguageCode(stored);
  if (fromStore) return fromStore;

  const langs =
    options?.navigatorLanguages !== undefined
      ? options.navigatorLanguages
      : typeof navigator !== 'undefined'
      ? navigator.languages
      : null;
  if (langs && langs.length > 0) {
    for (const candidate of langs) {
      const parsed = normalizeLanguageCode(candidate);
      if (parsed) return parsed;
    }
  }

  const single =
    options?.navigatorLanguage !== undefined
      ? options.navigatorLanguage
      : typeof navigator !== 'undefined'
      ? navigator.language
      : null;
  const fromNav = normalizeLanguageCode(single);
  if (fromNav) return fromNav;

  return 'en';
}

let activeLanguage: AppLanguage = detectInitialLanguage();

export function getAppLanguage(): AppLanguage {
  return activeLanguage;
}

export function setAppLanguageGlobal(lang: AppLanguage, persist = true): void {
  activeLanguage = lang;
  if (persist) {
    try {
      getStorage()?.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Ignore storage quota errors
    }
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang === 'de' ? 'de-AT' : 'en';
  }
}

export function getSportradarLocale(lang: AppLanguage = activeLanguage): string {
  return lang === 'de' ? 'de-AT' : 'en-US';
}

export function getDateLocale(lang: AppLanguage = activeLanguage): string {
  return lang === 'de' ? 'de-AT' : 'en-US';
}

export function localizeText(
  en: string,
  de: string,
  lang: AppLanguage = activeLanguage
): string {
  return lang === 'de' ? de : en;
}

export function formatLeagueGroupLabel(
  group: 'Pro & Cup' | 'Youth (Nachwuchs)',
  lang: AppLanguage = activeLanguage
): string {
  if (lang === 'de') {
    return group === 'Pro & Cup' ? 'Profi & Cup' : 'Nachwuchs';
  }
  return group;
}

export function localizeShotTypeLabel(
  key: string,
  fallback: string,
  lang: AppLanguage = activeLanguage
): string {
  if (lang !== 'de') return fallback;
  switch (key) {
    case 'dunk':
      return 'Dunk';
    case 'tipin':
      return 'Tip-In';
    case 'layup':
      return 'Korbleger';
    case 'floater_hook':
      return 'Floater / Hakenwurf';
    case 'pullup_fade':
      return 'Pull-Up / Step-Back';
    case 'jumpshot':
      return 'Sprungwurf';
    default:
      return fallback;
  }
}

export function localizeZoneLabel(
  zoneId: string,
  fallback: string,
  lang: AppLanguage = activeLanguage
): string {
  if (lang !== 'de') return fallback;
  switch (zoneId) {
    case 'rim':
      return 'Direkt am Korb';
    case 'paint':
      return 'Zone (Paint)';
    case 'mid_left':
      return 'Mitteldistanz Links';
    case 'mid_center':
      return 'Mitteldistanz Mitte';
    case 'mid_right':
      return 'Mitteldistanz Rechts';
    case 'three_corner_l':
      return 'Dreier Ecke Links';
    case 'three_corner_r':
      return 'Dreier Ecke Rechts';
    case 'three_wing_l':
      return 'Dreier Flügel Links';
    case 'three_top':
      return 'Dreier Mitte (Top)';
    case 'three_wing_r':
      return 'Dreier Flügel Rechts';
    default:
      return fallback;
  }
}

export interface I18nContextValue {
  lang: AppLanguage;
  isDe: boolean;
  sportradarLocale: string;
  dateLocale: string;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  /** Returns `de` when German is active, otherwise `en`. */
  msg: (en: string, de: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  isDe: false,
  sportradarLocale: 'en-US',
  dateLocale: 'en-US',
  setLang: () => {},
  toggleLang: () => {},
  msg: (en) => en,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    const initial = detectInitialLanguage();
    setAppLanguageGlobal(initial, false);
    return initial;
  });

  useEffect(() => {
    setAppLanguageGlobal(lang, false);
  }, [lang]);

  const setLang = useCallback((next: AppLanguage) => {
    setAppLanguageGlobal(next, true);
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLanguage = prev === 'de' ? 'en' : 'de';
      setAppLanguageGlobal(next, true);
      return next;
    });
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      isDe: lang === 'de',
      sportradarLocale: getSportradarLocale(lang),
      dateLocale: getDateLocale(lang),
      setLang,
      toggleLang,
      msg: (en: string, de: string) => (lang === 'de' ? de : en),
    }),
    [lang, setLang, toggleLang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
