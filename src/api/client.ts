import type {
  Booking,
  BookingsPage,
  CalendarPage,
  FriendsPage,
  Home,
  Notice,
  SettingsPage,
} from './types'
import { getActiveLocale } from '../lib/i18n'
import { getServerUrl, isNativeApp, needsServerUrl, resolveApiUrl } from './server'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code)
  }
}

export async function request<T>(
  path: `/api/${string}`,
  body?: object,
  csrf?: string,
  timeout = 20_000,
): Promise<T> {
  if (needsServerUrl()) {
    throw new ApiError('server_url_required', 0)
  }
  const headers = new Headers({
    Accept: 'application/json',
    'X-DateMe-Language': getActiveLocale(),
  })
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
    if (csrf) headers.set('X-CSRF-Token', csrf)
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  let response: Response
  try {
    const crossOriginWeb = !isNativeApp() && Boolean(getServerUrl())
    response = await fetch(resolveApiUrl(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      cache: 'no-store',
      credentials: crossOriginWeb ? 'include' : 'same-origin',
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('network_error', 0)
  } finally {
    window.clearTimeout(timer)
  }
  const result = await response.json().catch(() => {
    throw new ApiError('invalid_response', response.status)
  })
  if (!response.ok) throw new ApiError(result?.error?.code || 'request_failed', response.status)
  return result as T
}

export const readHome = () => request<Home>('/api/home')

export const readCalendar = (owner: string, month?: string) =>
  request<CalendarPage>(
    month
      ? `/api/calendars/${encodeURIComponent(owner)}?month=${encodeURIComponent(month)}`
      : `/api/calendars/${encodeURIComponent(owner)}`,
  )

export const readBookings = () => request<BookingsPage>('/api/bookings')
export const readBooking = (id: string) => request<Booking>(`/api/bookings/${encodeURIComponent(id)}`)
export const readFriends = () => request<FriendsPage>('/api/friends')
export const readNotifications = () => request<Notice[]>('/api/notifications')
export const readSettings = () => request<SettingsPage>('/api/settings')
