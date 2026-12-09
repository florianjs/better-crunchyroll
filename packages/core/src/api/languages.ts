/** Locales of the site's path prefixes ("/fr/watchlist"); no prefix is English. */
const PATH_LOCALES: Record<string, string> = {
  '': 'en-US',
  en: 'en-US',
  fr: 'fr-FR',
  de: 'de-DE',
  es: 'es-419',
  'es-es': 'es-ES',
  'pt-br': 'pt-BR',
  'pt-pt': 'pt-PT',
  it: 'it-IT',
  ru: 'ru-RU',
  ar: 'ar-SA',
  hi: 'hi-IN',
}

/** Content locale of a crunchyroll.com path: "/fr/..." → "fr-FR", "/pt-br/..." → "pt-BR", "/..." → "en-US". */
export function crLocaleFromPath(pathname: string): string {
  const m = /^\/([a-z]{2}(?:-[a-z]{2,3})?)(?:\/|$)/i.exec(pathname)
  const prefix = m?.[1]?.toLowerCase() ?? ''
  if (prefix in PATH_LOCALES) return PATH_LOCALES[prefix] as string
  const [lang, region] = prefix.split('-')
  // a two-letter first segment that is not a locale ("/series/...") is a page of the English site
  return lang && lang.length === 2 && !/^(?:series|watch)$/.test(prefix) ? `${lang}-${(region ?? lang).toUpperCase()}` : 'en-US'
}

/**
 * Audio language the view uses: the user's choice, else the selected Crunchyroll profile's, else the language of the
 * site version (the country), else Japanese.
 */
export function resolveAudio(choice: string | null | undefined, profileAudio: string | null | undefined, pathname: string): string {
  return choice || profileAudio || crLocaleFromPath(pathname) || 'ja-JP'
}

const SHORT: Record<string, string> = { 'es-419': 'ES-LA', 'es-ES': 'ES', 'pt-BR': 'PT-BR', 'pt-PT': 'PT', 'zh-TW': 'ZH-TW', 'zh-HK': 'ZH-HK' }

/** As on the site's cards: "fr-FR" → "FR", "es-419" → "ES-LA", "pt-BR" → "PT-BR". */
export function languageShort(locale: string): string {
  return SHORT[locale] ?? (locale.split('-')[0] ?? locale).toUpperCase()
}

/** "fr-FR" → "Français (France)", in the UI language. */
export function languageLabel(locale: string, uiLocale = 'fr'): string {
  let label: string | undefined
  try {
    label = new Intl.DisplayNames([uiLocale], { type: 'language' }).of(locale)
  } catch {
    label = undefined
  }
  const text = label && label !== locale ? label : locale
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Audio languages present in a catalogue, most frequent first. */
export function audioLanguagesOf(series: { audioLocales: string[] }[]): string[] {
  const count = new Map<string, number>()
  for (const s of series) for (const l of s.audioLocales) count.set(l, (count.get(l) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l)
}
