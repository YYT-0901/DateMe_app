import type { PluginListenerHandle } from '@capacitor/core'
import { hasNativeWebSocket, NativeWebSocket } from '../native/websocket'
import { ApiError, request } from './client'
import { needsServerUrl, resolveWsUrl } from './server'
import type { RealtimeEvent } from './types'

export type RealtimeStatus = 'disconnected' | 'connecting' | 'connected'

export type RealtimeClientOptions = {
  getCsrf: () => string
  isOnline: () => boolean
  onEvent: (event: RealtimeEvent, handledByNative?: boolean) => void
  onReconnect: () => void
  onStatusChange?: (status: RealtimeStatus) => void
  onAuthExpired: () => void
}

export type RealtimeConnection = {
  reconnectNow: () => void
  stop: () => void
}

const PING_INTERVAL_MS = 25_000
const PONG_TIMEOUT_MS = 15_000
const BASE_BACKOFF_MS = 1_000
const MAX_BACKOFF_MS = 30_000
const MAX_DEDUP_IDS = 200

export function createRealtimeConnection(options: RealtimeClientOptions): RealtimeConnection {
  const useNative = hasNativeWebSocket()
  let stopped = false
  let ws: WebSocket | null = null
  let nativeOpen = false
  let nativeConnId: number | null = null
  let nativeListenersReady: Promise<void> | null = null
  const nativeHandles: PluginListenerHandle[] = []
  let connecting = false
  let hasConnectedOnce = false
  let attempt = 0
  let reconnectTimer: number | null = null
  let pingTimer: number | null = null
  let pongTimer: number | null = null
  const seenIds: string[] = []
  const seenSet = new Set<string>()

  const setStatus = (status: RealtimeStatus) => {
    options.onStatusChange?.(status)
  }

  const clearHeartbeat = () => {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer)
      pingTimer = null
    }
    if (pongTimer !== null) {
      window.clearTimeout(pongTimer)
      pongTimer = null
    }
  }

  const clearTimers = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    clearHeartbeat()
  }

  const rememberId = (id: string): boolean => {
    if (seenSet.has(id)) return false
    seenSet.add(id)
    seenIds.push(id)
    if (seenIds.length > MAX_DEDUP_IDS) {
      const oldest = seenIds.shift()
      if (oldest) seenSet.delete(oldest)
    }
    return true
  }

  const handleIncomingText = (raw: string, handledByNative = false) => {
    if (pongTimer !== null) {
      window.clearTimeout(pongTimer)
      pongTimer = null
    }
    let parsed: RealtimeEvent
    try {
      parsed = JSON.parse(raw) as RealtimeEvent
    } catch {
      return
    }
    if (parsed.type === 'connected' || parsed.type === 'pong') return
    if (parsed.id && !rememberId(parsed.id)) return
    options.onEvent(parsed, handledByNative)
  }

  const scheduleReconnect = () => {
    if (stopped || reconnectTimer !== null) return
    if (!options.isOnline() || !options.getCsrf() || needsServerUrl()) {
      setStatus('disconnected')
      return
    }
    const baseDelay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt))
    attempt = Math.min(attempt + 1, 6)
    const jitter = baseDelay * (0.8 + Math.random() * 0.4)
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null
      void connect()
    }, Math.round(jitter))
  }

  const sendPing = () => {
    if (stopped) return
    if (useNative) {
      if (!nativeOpen) return
      void NativeWebSocket.send({ data: JSON.stringify({ type: 'ping' }) }).catch(() => {
        if (nativeOpen) {
          nativeOpen = false
          clearHeartbeat()
          void NativeWebSocket.disconnect().catch(() => undefined)
          scheduleReconnect()
        }
      })
    } else {
      if (!ws || ws.readyState !== WebSocket.OPEN) return
      try {
        ws.send(JSON.stringify({ type: 'ping' }))
      } catch {
        ws.close()
        return
      }
    }
    if (pongTimer === null) {
      const activeSocket = ws
      const activeNativeId = nativeConnId
      pongTimer = window.setTimeout(() => {
        pongTimer = null
        if (useNative) {
          if (nativeOpen && nativeConnId === activeNativeId) {
            nativeOpen = false
            clearHeartbeat()
            void NativeWebSocket.disconnect().catch(() => undefined)
            setStatus('disconnected')
            scheduleReconnect()
          }
        } else if (ws === activeSocket && activeSocket) {
          activeSocket.close()
        }
      }, PONG_TIMEOUT_MS)
    }
  }

  const startHeartbeat = () => {
    clearHeartbeat()
    pingTimer = window.setInterval(() => {
      sendPing()
    }, PING_INTERVAL_MS)
  }

  const onSocketOpened = () => {
    const isReconnect = hasConnectedOnce
    hasConnectedOnce = true
    attempt = 0
    setStatus('connected')
    startHeartbeat()
    if (isReconnect) {
      options.onReconnect()
    }
  }

  const ensureNativeListeners = () => {
    if (!useNative) return Promise.resolve()
    if (nativeListenersReady) return nativeListenersReady
    nativeListenersReady = (async () => {
      const handles = await Promise.all([
        NativeWebSocket.addListener('open', (ev) => {
          if (stopped) return
          if (nativeConnId !== null && ev.id < nativeConnId) return
          nativeConnId = ev.id
          nativeOpen = true
          connecting = false
          onSocketOpened()
        }),
        NativeWebSocket.addListener('message', (ev) => {
          if (stopped) return
          if (nativeConnId !== null && ev.id !== nativeConnId) return
          handleIncomingText(ev.data, Boolean(ev.handledByNative))
        }),
        NativeWebSocket.addListener('pong', (ev) => {
          if (stopped) return
          if (nativeConnId !== null && ev.id !== nativeConnId) return
          if (pongTimer !== null) {
            window.clearTimeout(pongTimer)
            pongTimer = null
          }
        }),
        NativeWebSocket.addListener('close', (ev) => {
          if (stopped) return
          if (nativeConnId !== null && ev.id < nativeConnId) return
          nativeConnId = ev.id
          nativeOpen = false
          connecting = false
          clearHeartbeat()
          setStatus('disconnected')
          scheduleReconnect()
        }),
      ])
      if (stopped) {
        for (const h of handles) void h.remove().catch(() => undefined)
      } else {
        nativeHandles.push(...handles)
      }
    })()
    return nativeListenersReady
  }

  const connect = async () => {
    if (stopped || connecting) return
    if (useNative) {
      if (nativeOpen) return
    } else if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return
    }
    const csrf = options.getCsrf()
    if (!csrf || !options.isOnline() || needsServerUrl()) {
      setStatus('disconnected')
      return
    }

    connecting = true
    setStatus('connecting')

    let ticket: string
    try {
      const result = await request<{ ticket: string }>('/api/ws/ticket', {}, csrf, 10_000)
      ticket = result.ticket
    } catch (failure) {
      connecting = false
      if (stopped) return
      if (failure instanceof ApiError && failure.status === 401) {
        setStatus('disconnected')
        options.onAuthExpired()
        return
      }
      setStatus('disconnected')
      scheduleReconnect()
      return
    }

    if (stopped) {
      connecting = false
      return
    }

    const wsUrl = resolveWsUrl(`/api/ws?ticket=${encodeURIComponent(ticket)}`)

    if (useNative) {
      try {
        await ensureNativeListeners()
        if (stopped) {
          connecting = false
          return
        }
        const { id } = await NativeWebSocket.connect({ url: wsUrl })
        if (stopped) {
          void NativeWebSocket.disconnect().catch(() => undefined)
          connecting = false
          return
        }
        if (nativeConnId === null || id > nativeConnId) {
          nativeConnId = id
        }
      } catch {
        connecting = false
        nativeOpen = false
        setStatus('disconnected')
        scheduleReconnect()
      }
      return
    }

    let socket: WebSocket
    try {
      socket = new WebSocket(wsUrl)
    } catch {
      connecting = false
      setStatus('disconnected')
      scheduleReconnect()
      return
    }

    ws = socket
    connecting = false

    socket.onopen = () => {
      if (stopped || ws !== socket) {
        socket.close(1000, 'stale')
        return
      }
      onSocketOpened()
    }

    socket.onmessage = (message) => {
      if (stopped || ws !== socket) return
      if (typeof message.data !== 'string') return
      handleIncomingText(message.data, false)
    }

    socket.onerror = () => {
      if (ws === socket && socket.readyState === WebSocket.OPEN) {
        socket.close()
      }
    }

    socket.onclose = () => {
      if (ws === socket) {
        ws = null
        clearHeartbeat()
        setStatus('disconnected')
        if (!stopped) {
          scheduleReconnect()
        }
      }
    }
  }

  void connect()

  return {
    reconnectNow() {
      if (stopped) return
      if (useNative) {
        if (nativeOpen) {
          sendPing()
          return
        }
      } else if (ws && ws.readyState === WebSocket.OPEN) {
        sendPing()
        return
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      attempt = 0
      void connect()
    },
    stop() {
      stopped = true
      clearTimers()
      if (useNative) {
        nativeOpen = false
        void NativeWebSocket.disconnect().catch(() => undefined)
        for (const handle of nativeHandles.splice(0)) {
          void handle.remove().catch(() => undefined)
        }
      } else {
        const current = ws
        ws = null
        if (current && (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING)) {
          try {
            current.close(1000, 'client_closed')
          } catch {
            /* Ignore close errors during teardown. */
          }
        }
      }
      setStatus('disconnected')
    },
  }
}
