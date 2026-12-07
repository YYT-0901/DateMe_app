import type { CalendarPage, Home } from '../api/types'

const HOME_CACHE_KEY = 'dateme_mobile_home_cache_v1'
const CALENDAR_CACHE_KEY = 'dateme_mobile_cal_cache_v2'

type CachedHome = {
  savedAt: number
  viewer: Home['viewer']
  now: string
  members: Home['members']
  counts: Home['counts']
}

type CachedCalendar = {
  savedAt: number
  viewer: string
  page: CalendarPage
}

export function saveHomeCache(home: Home): void {
  try {
    const payload: CachedHome = {
      savedAt: Date.now(),
      viewer: home.viewer,
      now: home.now,
      members: home.members,
      counts: home.counts,
    }
    window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(payload))
  } catch {
    /* Ignore storage errors. */
  }
}

export function readHomeCache(): CachedHome | null {
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CachedHome
    if (!parsed?.viewer?.id || !Array.isArray(parsed.members)) return null
    return parsed
  } catch {
    return null
  }
}

export function saveCalendarCache(viewer: string, page: CalendarPage): void {
  try {
    const payload: CachedCalendar = {
      savedAt: Date.now(),
      viewer,
      page,
    }
    window.localStorage.setItem(CALENDAR_CACHE_KEY, JSON.stringify(payload))
  } catch {
    /* Ignore storage errors. */
  }
}

export function readCalendarCache(viewer: string, owner: string): CalendarPage | null {
  try {
    const raw = window.localStorage.getItem(CALENDAR_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CachedCalendar
    if (parsed?.viewer !== viewer || parsed?.page?.owner !== owner || !parsed?.page?.month) return null
    return parsed.page
  } catch {
    return null
  }
}

export function clearOfflineCache(): void {
  try {
    window.localStorage.removeItem(HOME_CACHE_KEY)
    window.localStorage.removeItem(CALENDAR_CACHE_KEY)
  } catch {
    /* Ignore storage errors. */
  }
}
