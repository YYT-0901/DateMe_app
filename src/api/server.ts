import { Capacitor } from '@capacitor/core'

const SERVER_URL_KEY = 'dateme_server_url'
const DEFAULT_NATIVE_SERVER_URL = 'http://8.152.103.207:8888'
const envBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin + parsed.pathname.replace(/\/+$/, '')
  } catch {
    return null
  }
}

export function getStoredServerUrl(): string {
  try {
    const saved = window.localStorage.getItem(SERVER_URL_KEY)
    if (saved) return normalizeServerUrl(saved) ?? ''
  } catch {
    /* Storage may be unavailable in restricted WebViews. */
  }
  return ''
}

export function getServerUrl(): string {
  return getStoredServerUrl() || envBaseUrl || (isNativeApp() ? DEFAULT_NATIVE_SERVER_URL : '')
}

export function setServerUrl(raw: string): string | null {
  const normalized = normalizeServerUrl(raw)
  if (normalized === null) return null
  try {
    if (normalized) window.localStorage.setItem(SERVER_URL_KEY, normalized)
    else window.localStorage.removeItem(SERVER_URL_KEY)
  } catch {
    /* Ignore storage quota/restriction errors. */
  }
  return normalized
}

export function needsServerUrl(): boolean {
  return isNativeApp() && !getServerUrl()
}

export function resolveApiUrl(path: string): string {
  const base = getServerUrl()
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  return base ? `${base}${cleanPath}` : cleanPath
}

export function resolveWsUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const base = getServerUrl()
  if (base) {
    const parsed = new URL(base)
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:'
    const prefix = parsed.pathname.replace(/\/+$/, '')
    return `${parsed.origin}${prefix}${cleanPath}`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}${cleanPath}`
}

export async function testServerHealth(rawUrl: string): Promise<{ ok: boolean; normalized: string }> {
  const normalized = normalizeServerUrl(rawUrl)
  if (normalized === null || (!normalized && isNativeApp())) {
    return { ok: false, normalized: '' }
  }
  const target = normalized ? `${normalized}/healthz` : '/healthz'
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(target, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    return { ok: response.ok, normalized }
  } catch {
    return { ok: false, normalized }
  } finally {
    window.clearTimeout(timer)
  }
}
