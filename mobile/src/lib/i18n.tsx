import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { en, hi, te, type StringKey } from '@/lib/strings';

export type Lang = 'en' | 'hi' | 'te';

export const LANGUAGES: { value: Lang; native: string; english: string }[] = [
  { value: 'en', native: 'English', english: 'English' },
  { value: 'hi', native: 'हिन्दी', english: 'Hindi' },
  { value: 'te', native: 'తెలుగు', english: 'Telugu' },
];

const TABLES: Record<Lang, Record<StringKey, string>> = { en, hi, te };
const LOCALE_TAG: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };
const STORAGE_KEY = 'kit.language';

/** Keys that have `_one` / `_other` forms, addressed without the suffix. */
type PluralBase = StringKey extends infer K ? (K extends `${infer B}_one` ? B : never) : never;
export type TKey = StringKey | PluralBase;
export type TParams = Record<string, string | number>;

// The language in use, for code outside React (notification text, date helpers).
let current: Lang = 'en';
function setCurrent(lang: Lang): Lang {
  current = lang;
  return lang;
}

export function translate(key: TKey, params?: TParams, lang: Lang = current): string {
  const table = TABLES[lang];
  let text: string | undefined;
  if (params && typeof params.count === 'number') {
    text = table[`${key}_${params.count === 1 ? 'one' : 'other'}` as StringKey];
  }
  text ??= table[key as StringKey] ?? en[key as StringKey] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

export function currentLocale(): string {
  return LOCALE_TAG[current];
}

export function deviceLanguage(): Lang {
  const code = getLocales()[0]?.languageCode;
  return code === 'hi' || code === 'te' ? code : 'en';
}

type I18n = {
  lang: Lang;
  /** False until the person has picked a language once on this device. */
  chosen: boolean;
  ready: boolean;
  setLang: (lang: Lang) => void;
  t: (key: TKey, params?: TParams) => string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => setCurrent(deviceLanguage()));
  const [chosen, setChosen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved === 'en' || saved === 'hi' || saved === 'te') {
        setCurrent(saved);
        setLangState(saved);
        setChosen(true);
      }
      setReady(true);
    });
  }, []);

  const setLang = useCallback((next: Lang) => {
    setCurrent(next);
    setLangState(next);
    setChosen(true);
    AsyncStorage.setItem(STORAGE_KEY, next);
  }, []);

  const value = useMemo<I18n>(
    () => ({ lang, chosen, ready, setLang, t: (key, params) => translate(key, params, lang) }),
    [lang, chosen, ready, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

export function useT() {
  return useI18n().t;
}

/**
 * Space Grotesk and Inter have no Devanagari or Telugu, so Hindi and Telugu
 * swap in the matching Noto Sans weight (which also covers Latin and ₹).
 */
const SCRIPT_FONT: Record<Exclude<Lang, 'en'>, Record<string, string>> = {
  hi: {
    SpaceGrotesk_700Bold: 'NotoSansDevanagari_700Bold',
    SpaceGrotesk_600SemiBold: 'NotoSansDevanagari_600SemiBold',
    Inter_400Regular: 'NotoSansDevanagari_400Regular',
    Inter_500Medium: 'NotoSansDevanagari_500Medium',
    Inter_600SemiBold: 'NotoSansDevanagari_600SemiBold',
  },
  te: {
    SpaceGrotesk_700Bold: 'NotoSansTelugu_700Bold',
    SpaceGrotesk_600SemiBold: 'NotoSansTelugu_600SemiBold',
    Inter_400Regular: 'NotoSansTelugu_400Regular',
    Inter_500Medium: 'NotoSansTelugu_500Medium',
    Inter_600SemiBold: 'NotoSansTelugu_600SemiBold',
  },
};

export function scriptFont(family: string | undefined, lang: Lang): string | undefined {
  if (!family || lang === 'en') return family;
  return SCRIPT_FONT[lang][family] ?? family;
}
