import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { NotificationTapPayload } from './notifications'

export type NativeWSOpenEvent = { id: number }
export type NativeWSMessageEvent = { id: number; data: string; handledByNative?: boolean }
export type NativeWSCloseEvent = { id: number; reason?: string }
export type NativeWSPongEvent = { id: number }

export interface NativeWebSocketPluginInterface {
  connect(options: { url: string }): Promise<{ id: number }>
  send(options: { data: string }): Promise<void>
  disconnect(): Promise<void>
  consumePendingTap(): Promise<{ tap?: NotificationTapPayload }>
  isFirebaseConfigured(): Promise<{ configured: boolean }>
  addListener(eventName: 'open', listenerFunc: (event: NativeWSOpenEvent) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'message', listenerFunc: (event: NativeWSMessageEvent) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'close', listenerFunc: (event: NativeWSCloseEvent) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'pong', listenerFunc: (event: NativeWSPongEvent) => void): Promise<PluginListenerHandle>
  addListener(
    eventName: 'notificationTap',
    listenerFunc: (event: NotificationTapPayload) => void,
  ): Promise<PluginListenerHandle>
}

export const NativeWebSocket = registerPlugin<NativeWebSocketPluginInterface>('NativeWebSocket')

export function hasNativeWebSocket(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeWebSocket')
}
