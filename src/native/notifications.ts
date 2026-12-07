import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications, type ActionPerformed } from '@capacitor/local-notifications'
import type { RealtimeEvent } from '../api/types'

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

export type NotificationTapPayload = {
  route?: 'calendar' | 'bookings' | 'friends' | 'messages' | 'settings'
  bookingId?: string
  invitationId?: string
  event?: string
}

const CHANNEL_ID = 'dateme_messages'
const PROMPT_KEY_PREFIX = 'dateme_notif_prompt_v1:'

let nativeActive = true
let channelReady = false
let nextNotificationId = 1000

function hasNativeLocalNotifications(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')
}

function hasWebNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

function mapNativePermission(display: string | undefined): NotificationPermissionState {
  if (display === 'granted') return 'granted'
  if (display === 'denied') return 'denied'
  return 'prompt'
}

function mapWebPermission(permission: NotificationPermission): NotificationPermissionState {
  if (permission === 'granted') return 'granted'
  if (permission === 'denied') return 'denied'
  return 'prompt'
}

function numericNotificationId(seed?: string): number {
  if (!seed) {
    nextNotificationId = (nextNotificationId % 2_000_000_000) + 1
    return nextNotificationId
  }
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const positive = Math.abs(hash | 0)
  return positive > 0 ? positive : 1
}

export function isAppInForeground(): boolean {
  if (typeof document === 'undefined') return true
  if (Capacitor.isNativePlatform()) {
    return nativeActive && !document.hidden
  }
  const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true
  return !document.hidden && focused
}

export async function ensureNotificationChannel(locale: 'zh-CN' | 'en' = 'zh-CN'): Promise<void> {
  if (channelReady || !hasNativeLocalNotifications() || Capacitor.getPlatform() !== 'android') return
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: locale === 'en' ? 'DateMe alerts' : 'DateMe 消息提醒',
      description:
        locale === 'en'
          ? 'Friend requests, booking requests, and schedule confirmations'
          : '好友请求、预约请求与预约确认等实时通知',
      importance: 4,
      visibility: 1,
      vibration: true,
    })
    channelReady = true
  } catch {
    /* Ignore channel creation failure on unsupported environments. */
  }
}

export function initSystemNotifications(
  onTap: (payload: NotificationTapPayload) => void,
  locale: 'zh-CN' | 'en' = 'zh-CN',
): () => void {
  const handles: Array<Promise<{ remove: () => Promise<void> }>> = []

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('App')) {
    void App.getState()
      .then(({ isActive }) => {
        nativeActive = isActive
      })
      .catch(() => undefined)
    handles.push(
      App.addListener('appStateChange', ({ isActive }) => {
        nativeActive = isActive
      }),
    )
  }

  if (hasNativeLocalNotifications()) {
    void ensureNotificationChannel(locale)
    handles.push(
      LocalNotifications.addListener('localNotificationActionPerformed', (action: ActionPerformed) => {
        const extra = (action.notification.extra ?? {}) as NotificationTapPayload
        onTap({
          route: extra.route,
          bookingId: extra.bookingId,
          invitationId: extra.invitationId,
          event: extra.event,
        })
      }),
    )
  }

  return () => {
    for (const handle of handles) {
      void handle.then((subscription) => subscription.remove()).catch(() => undefined)
    }
  }
}

export async function checkNotificationPermission(): Promise<NotificationPermissionState> {
  if (hasNativeLocalNotifications()) {
    try {
      const status = await LocalNotifications.checkPermissions()
      return mapNativePermission(status.display)
    } catch {
      return 'unsupported'
    }
  }
  if (hasWebNotifications()) {
    return mapWebPermission(window.Notification.permission)
  }
  return 'unsupported'
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (hasNativeLocalNotifications()) {
    try {
      const status = await LocalNotifications.requestPermissions()
      const mapped = mapNativePermission(status.display)
      if (mapped === 'granted') {
        await ensureNotificationChannel()
      }
      return mapped
    } catch {
      return 'denied'
    }
  }
  if (hasWebNotifications()) {
    try {
      const permission = await window.Notification.requestPermission()
      return mapWebPermission(permission)
    } catch {
      return 'denied'
    }
  }
  return 'unsupported'
}

export async function showSystemNotification(
  event: RealtimeEvent,
  onWebTap?: (payload: NotificationTapPayload) => void,
): Promise<boolean> {
  const title = event.title?.trim() || 'DateMe'
  const body = event.body?.trim() || ''
  const payload: NotificationTapPayload = {
    route: event.route,
    bookingId: event.bookingId,
    invitationId: event.invitationId,
    event: event.event,
  }

  if (hasNativeLocalNotifications()) {
    try {
      const permission = await checkNotificationPermission()
      if (permission !== 'granted') return false
      await ensureNotificationChannel()
      await LocalNotifications.schedule({
        notifications: [
          {
            id: numericNotificationId(event.id),
            title,
            body,
            channelId: CHANNEL_ID,
            extra: payload,
          },
        ],
      })
      return true
    } catch {
      return false
    }
  }

  if (hasWebNotifications() && window.Notification.permission === 'granted') {
    try {
      const notification = new window.Notification(title, {
        body,
        tag: event.id || undefined,
      })
      notification.onclick = () => {
        window.focus()
        notification.close()
        onWebTap?.(payload)
      }
      return true
    } catch {
      return false
    }
  }

  return false
}

export function hasSeenNotificationPrompt(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${PROMPT_KEY_PREFIX}${userId}`) === 'done'
  } catch {
    return false
  }
}

export function markNotificationPromptSeen(userId: string): void {
  try {
    window.localStorage.setItem(`${PROMPT_KEY_PREFIX}${userId}`, 'done')
  } catch {
    /* Ignore storage restriction errors. */
  }
}
