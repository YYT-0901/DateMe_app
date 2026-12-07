import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications'
import { request } from '../api/client'
import type { RealtimeEvent, RealtimeScope } from '../api/types'
import { ensureNotificationChannel, type NotificationTapPayload } from './notifications'
import { hasNativeWebSocket, NativeWebSocket } from './websocket'

const PUSH_TOKEN_KEY = 'dateme_push_token_v1'

export type PushInitHandlers = {
  onToken: (token: string, platform: 'android' | 'ios') => void
  onForegroundMessage: (event: RealtimeEvent) => void
  onTap: (payload: NotificationTapPayload) => void
}

export function getPushPlatform(): 'android' | 'ios' | null {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('PushNotifications')) {
    return null
  }
  const platform = Capacitor.getPlatform()
  return platform === 'android' || platform === 'ios' ? platform : null
}

function parseRoute(value: unknown): NotificationTapPayload['route'] {
  if (
    value === 'calendar' ||
    value === 'bookings' ||
    value === 'friends' ||
    value === 'messages' ||
    value === 'settings'
  ) {
    return value
  }
  return undefined
}

function scopesForRoute(route?: NotificationTapPayload['route']): RealtimeScope[] {
  switch (route) {
    case 'bookings':
      return ['home', 'bookings', 'calendar', 'messages']
    case 'friends':
      return ['home', 'friends', 'calendar', 'messages']
    case 'calendar':
      return ['home', 'calendar', 'messages']
    default:
      return ['home', 'messages']
  }
}

function extractTapPayload(data: Record<string, unknown> | undefined): NotificationTapPayload {
  const safe = data ?? {}
  return {
    route: parseRoute(safe.route),
    bookingId: typeof safe.bookingId === 'string' && safe.bookingId ? safe.bookingId : undefined,
    invitationId:
      typeof safe.invitationId === 'string' && safe.invitationId ? safe.invitationId : undefined,
    event: typeof safe.event === 'string' && safe.event ? safe.event : undefined,
  }
}

function saveCachedPushToken(token: string): void {
  try {
    if (token) window.localStorage.setItem(PUSH_TOKEN_KEY, token)
    else window.localStorage.removeItem(PUSH_TOKEN_KEY)
  } catch {
    /* Ignore storage restrictions. */
  }
}

export function getCachedPushToken(): string {
  try {
    return window.localStorage.getItem(PUSH_TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function initPushNotifications(handlers: PushInitHandlers): () => void {
  const platform = getPushPlatform()
  if (!platform) return () => {}

  const handles: Array<Promise<PluginListenerHandle>> = [
    PushNotifications.addListener('registration', (token: Token) => {
      const value = token.value?.trim()
      if (!value) return
      saveCachedPushToken(value)
      handlers.onToken(value, platform)
    }),
    PushNotifications.addListener('registrationError', () => {
      /* Missing google-services.json or unavailable GMS should never disrupt app usage. */
    }),
    PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
      const data = (notification.data ?? {}) as Record<string, unknown>
      const tap = extractTapPayload(data)
      const id = typeof data.id === 'string' && data.id ? data.id : notification.id || undefined
      const title =
        notification.title?.trim() ||
        (typeof data.title === 'string' ? data.title.trim() : '') ||
        'DateMe'
      const body =
        notification.body?.trim() || (typeof data.body === 'string' ? data.body.trim() : '')
      handlers.onForegroundMessage({
        type: 'notification',
        event: tap.event,
        id,
        title,
        body,
        bookingId: tap.bookingId,
        invitationId: tap.invitationId,
        route: tap.route ?? 'messages',
        notify: true,
        scopes: scopesForRoute(tap.route),
      })
    }),
    PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
      const data = (action.notification.data ?? {}) as Record<string, unknown>
      handlers.onTap(extractTapPayload(data))
    }),
  ]

  return () => {
    for (const handle of handles) {
      void handle.then((subscription) => subscription.remove()).catch(() => undefined)
    }
  }
}

async function canRegisterFCM(platform: 'android' | 'ios'): Promise<boolean> {
  if (platform === 'android' && hasNativeWebSocket()) {
    try {
      const { configured } = await NativeWebSocket.isFirebaseConfigured()
      if (!configured) return false
    } catch {
      return false
    }
  }
  return true
}

export async function registerPushDevice(locale: 'zh-CN' | 'en' = 'zh-CN'): Promise<void> {
  const platform = getPushPlatform()
  if (!platform) return
  if (!(await canRegisterFCM(platform))) return
  try {
    const status = await PushNotifications.checkPermissions()
    if (status.receive !== 'granted') return
    await ensureNotificationChannel(locale)
    await PushNotifications.register()
  } catch {
    /* Ignore push registration failures when FCM is unconfigured or GMS is absent. */
  }
}

export async function syncPushTokenWithBackend(
  token: string,
  platform: 'android' | 'ios',
  csrf: string,
): Promise<boolean> {
  if (!token || !csrf) return false
  try {
    await request('/api/devices/push', { platform, token }, csrf, 10_000)
    return true
  } catch {
    return false
  }
}

export async function unregisterPushDevice(csrf: string): Promise<void> {
  const token = getCachedPushToken()
  if (!token || !csrf) return
  try {
    await request('/api/devices/push/delete', { token }, csrf, 8_000)
  } catch {
    /* Best-effort cleanup so logout never stalls offline. */
  }
}
