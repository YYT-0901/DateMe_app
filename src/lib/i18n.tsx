import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { en } from './locales/en'
import { zhCN, type Messages } from './locales/zh-CN'

export type Locale = 'zh-CN' | 'en'
export const DEFAULT_LOCALE: Locale = 'zh-CN'
const STORAGE_KEY = 'dateme_locale'

const catalogs: Record<Locale, Messages> = {
  'zh-CN': zhCN,
  en,
}

export function normalizeLocale(value: unknown): Locale | null {
  if (value === 'zh-CN' || value === 'en') return value
  return null
}

function readStoredLocale(): Locale {
  try {
    return normalizeLocale(window.localStorage.getItem(STORAGE_KEY)) ?? DEFAULT_LOCALE
  } catch {
    return DEFAULT_LOCALE
  }
}

function writeStoredLocale(locale: Locale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    /* Storage may be restricted in private contexts. */
  }
}

let currentLocale: Locale = readStoredLocale()

export function getActiveLocale(): Locale {
  return currentLocale
}

export function messagesFor(locale: Locale = currentLocale): Messages {
  return catalogs[locale]
}

type I18nContextValue = {
  locale: Locale
  t: Messages
  setLocale: (next: Locale) => void
  toggleLocale: () => Locale
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readStoredLocale())
  const t = catalogs[locale]

  currentLocale = locale

  useEffect(() => {
    currentLocale = locale
    writeStoredLocale(locale)
    document.documentElement.lang = locale
    document.title = catalogs[locale].app.title
    const description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', catalogs[locale].app.description)
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    currentLocale = next
    writeStoredLocale(next)
    setLocaleState(next)
  }, [])

  const toggleLocale = useCallback(() => {
    const next: Locale = currentLocale === 'zh-CN' ? 'en' : 'zh-CN'
    setLocale(next)
    return next
  }, [setLocale])

  return (
    <I18nContext.Provider value={{ locale, t, setLocale, toggleLocale }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n() {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside I18nProvider')
  return value
}
