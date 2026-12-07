import { ApiError } from './client'
import { getServerUrl, isNativeApp, needsServerUrl, resolveApiUrl } from './server'
import { getActiveLocale } from '../lib/i18n'

export type AssistantAction = {
  token: string
  operation: 'activities' | 'bookings' | 'availability' | 'availability/default'
  timezone: string
  friend?: string
  expires: string
  command: {
    title: string
    start: string
    end: string
    place: string
    notes: string
    day: string
    mode: string
    defaultAvailability?: { enabled: boolean; start: string; end: string } | null
  }
}

export type AssistantReply = { message: string; action?: AssistantAction }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isReply(value: unknown): value is AssistantReply {
  if (!isRecord(value) || typeof value.message !== 'string') return false
  if (value.action === undefined) return true
  const action = value.action
  if (!isRecord(action) || !isRecord(action.command)) return false
  const command = action.command
  const hours = command.defaultAvailability
  if (
    hours !== undefined &&
    hours !== null &&
    (!isRecord(hours) ||
      typeof hours.enabled !== 'boolean' ||
      typeof hours.start !== 'string' ||
      typeof hours.end !== 'string')
  )
    return false
  return (
    typeof action.token === 'string' &&
    typeof action.timezone === 'string' &&
    typeof action.expires === 'string' &&
    (action.friend === undefined || typeof action.friend === 'string') &&
    ['activities', 'bookings', 'availability', 'availability/default'].includes(
      String(action.operation),
    ) &&
    ['title', 'start', 'end', 'place', 'notes', 'day', 'mode'].every(
      (key) => typeof command[key] === 'string',
    )
  )
}

export async function streamAssistant({
  messages,
  csrf,
  signal,
  onText,
}: {
  messages: { role: string; content: string }[]
  csrf: string
  signal: AbortSignal
  onText: (text: string) => void
}): Promise<AssistantReply> {
  if (needsServerUrl()) {
    throw new ApiError('server_url_required', 0)
  }

  const native = isNativeApp()
  const timeoutController = new AbortController()
  const onAbort = () => timeoutController.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = window.setTimeout(() => timeoutController.abort(), 65_000)

  try {
    const crossOriginWeb = !native && Boolean(getServerUrl())
    const response = await fetch(resolveApiUrl('/api/assistant/chat'), {
      method: 'POST',
      headers: {
        // CapacitorHttp buffers responses natively, so request JSON mode on native iOS/Android
        // and stream SSE chunks on web preview.
        Accept: native ? 'application/json' : 'text/event-stream',
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        'X-DateMe-Language': getActiveLocale(),
      },
      credentials: crossOriginWeb ? 'include' : 'same-origin',
      cache: 'no-store',
      signal: timeoutController.signal,
      body: JSON.stringify({ messages }),
    })

    if (!response.ok) {
      const failure: unknown = await response.json().catch(() => null)
      const code =
        isRecord(failure) && isRecord(failure.error) && typeof failure.error.code === 'string'
          ? failure.error.code
          : 'request_failed'
      throw new ApiError(code, response.status)
    }

    const contentType = response.headers.get('Content-Type') ?? ''
    if (native || contentType.includes('application/json')) {
      const payload: unknown = await response.json().catch(() => null)
      if (!isReply(payload)) throw new ApiError('invalid_response', 502)
      onText(payload.message)
      return payload
    }

    if (!response.body || !contentType.startsWith('text/event-stream')) {
      throw new ApiError('invalid_response', 502)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let buffer = ''
    let text = ''
    let total = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) throw new ApiError('assistant_stream_interrupted', 502)
        total += value.byteLength
        if (total > 256 * 1024) throw new ApiError('invalid_response', 502)
        buffer += decoder.decode(value, { stream: true })
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, '')
          buffer = buffer.slice(newline + 1)
          if (line.startsWith('data:')) {
            const event: unknown = JSON.parse(line.slice(5))
            if (!isRecord(event)) throw new ApiError('invalid_response', 502)
            if (event.type === 'delta' && typeof event.text === 'string') {
              text += event.text
              onText(text)
            } else if (event.type === 'reset') {
              text = ''
              onText(text)
            } else if (event.type === 'done' && isReply(event.reply)) {
              return event.reply
            } else if (
              event.type === 'error' &&
              typeof event.code === 'string' &&
              typeof event.status === 'number'
            ) {
              throw new ApiError(event.code, event.status)
            } else if (event.type !== 'start') {
              throw new ApiError('invalid_response', 502)
            }
          }
          newline = buffer.indexOf('\n')
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined)
      reader.releaseLock()
    }
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}
