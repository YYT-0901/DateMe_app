import type { Range } from '../api/types'
import { InputError, zonesFor } from './copy'
import { getActiveLocale, messagesFor, type Locale } from './i18n'

const hourMs = 3_600_000
const formatters = new Map<string, Intl.DateTimeFormat>()
const enShortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const enLongMonths = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const pad = (value: number) => String(value).padStart(2, '0')

export function weekdaysFor(locale: Locale = getActiveLocale()) {
  return locale === 'en'
    ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    : ['一', '二', '三', '四', '五', '六', '日']
}

export function miniWeekdaysFor(locale: Locale = getActiveLocale()) {
  return locale === 'en'
    ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
    : ['一', '二', '三', '四', '五', '六', '日']
}

export const zoneLabel = (zone: string, locale: Locale = getActiveLocale()) =>
  zonesFor(locale).find(([id]) => id === zone)?.[1] ?? zone

export function addDays(day: string, count: number) {
  const value = new Date(`${day}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + count)
  return value.toISOString().slice(0, 10)
}

export function weekdayIndex(day: string) {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7
}

export function weekFor(day: string) {
  return addDays(day, -weekdayIndex(day))
}

export function monthFor(day: string) {
  return day.slice(0, 7)
}

export function addMonths(month: string, delta: number) {
  const [year, mon] = month.split('-').map(Number)
  const next = new Date(Date.UTC(year, mon - 1 + delta, 1))
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}`
}

export function zonedParts(value: string | number, zone: string) {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(zone, formatter)
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(value)).map((part) => [part.type, part.value]),
  )
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    hour: Number(parts.hour) + Number(parts.minute) / 60,
  }
}

export function localInstant(day: string, time: string, zone: string, locale: Locale = getActiveLocale()) {
  const catalog = messagesFor(locale)
  const target = Date.parse(`${day}T${time}:00Z`)
  if (!Number.isFinite(target)) throw new InputError(catalog.app.invalidDateRange)
  let value = target
  for (let attempt = 0; attempt < 3; attempt++) {
    const part = zonedParts(value, zone)
    value += target - Date.parse(`${part.day}T${part.time}:00Z`)
  }
  const matching = (instant: number) => {
    const part = zonedParts(instant, zone)
    return part.day === day && part.time === time
  }
  if (!matching(value)) throw new InputError(catalog.errorLabels.invalid_local_time)
  if ([value - hourMs, value + hourMs].some(matching))
    throw new InputError(catalog.errorLabels.ambiguous_local_time)
  return value
}

export function rangeFromLocal(
  day: string,
  time: string,
  hours: number,
  zone: string,
  locale: Locale = getActiveLocale(),
): Range {
  const catalog = messagesFor(locale)
  if (!Number.isSafeInteger(hours) || hours < 1) throw new InputError(catalog.errorLabels.invalid_duration)
  const start = localInstant(day, time, zone, locale)
  const end = new Date(start + hours * hourMs)
  if (!Number.isFinite(end.getTime())) throw new InputError(catalog.app.endOutOfRange)
  return { start: new Date(start).toISOString(), end: end.toISOString() }
}

export const duration = (range: Range) => (Date.parse(range.end) - Date.parse(range.start)) / hourMs
export const nextSlot = (now: number, zone: string) =>
  zonedParts(Math.ceil((now + 60_000) / (hourMs / 2)) * (hourMs / 2), zone)

export function dayLabel(day: string, locale: Locale = getActiveLocale()) {
  const month = Number(day.slice(5, 7))
  const date = Number(day.slice(8))
  if (locale === 'en') return `${enShortMonths[month - 1] ?? month} ${date}`
  return `${month}月${date}日`
}

export function monthTileLabel(day: string, locale: Locale = getActiveLocale()) {
  const month = Number(day.slice(5, 7))
  if (locale === 'en') return enShortMonths[month - 1] ?? String(month)
  return `${month}月`
}

export function monthYearLabel(year: number, month: number, locale: Locale = getActiveLocale()) {
  if (locale === 'en') return `${enLongMonths[month - 1] ?? month} ${year}`
  return `${year} 年 ${month} 月`
}

export function rangeLabel(range: Range, zone: string, full = false, locale: Locale = getActiveLocale()) {
  const start = zonedParts(range.start, zone)
  const end = zonedParts(range.end, zone)
  return `${full ? `${dayLabel(start.day, locale)} · ` : ''}${start.time}–${start.day === end.day ? '' : `${dayLabel(end.day, locale)} `}${end.time}`
}

export const timestamp = (instant: string, zone: string, locale: Locale = getActiveLocale()) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(instant))
