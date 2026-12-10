import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { getServerUrl, resolveApiUrl } from '../api/server'

const PENDING_OAUTH_KEY = 'dateme_pending_oauth'
const PENDING_OAUTH_TTL_MS = 10 * 60 * 1000
const MAX_PROCESSED_URLS = 20

export type NativeOAuthCallback = {
  rawUrl: string
  ticket: string
  error: string
}

type PendingOAuth = {
  verifier: string
  serverUrl: string
  expiresAt: number
}

let listenerInitialized = false
let launchUrlChecked = false
let bufferedCallback: { callback: NativeOAuthCallback; receivedAt: number } | null = null
const activeHandlers = new Set<(cb: NativeOAuthCallback) => void>()
const processedUrls: string[] = []

function rememberProcessedUrl(rawUrl: string): boolean {
  if (processedUrls.includes(rawUrl)) return false
  processedUrls.push(rawUrl)
  if (processedUrls.length > MAX_PROCESSED_URLS) processedUrls.shift()
  return true
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function randomHex32(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

// FIPS 180-4 SHA-256 fallback when WebView runs in a non-secure HTTP dev origin.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function sha256FallbackHex(input: Uint8Array): string {
  const bitLen = input.length * 8
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64
  const buf = new Uint8Array(paddedLen)
  buf.set(input)
  buf[input.length] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3)
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (s0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  outView.setUint32(0, h0, false)
  outView.setUint32(4, h1, false)
  outView.setUint32(8, h2, false)
  outView.setUint32(12, h3, false)
  outView.setUint32(16, h4, false)
  outView.setUint32(20, h5, false)
  outView.setUint32(24, h6, false)
  outView.setUint32(28, h7, false)
  return bytesToHex(out)
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      return bytesToHex(new Uint8Array(digest))
    } catch {
      /* Fall back to pure-TS SHA-256 in restricted contexts. */
    }
  }
  return sha256FallbackHex(bytes)
}

function savePendingOAuth(record: PendingOAuth): void {
  const serialized = JSON.stringify(record)
  try {
    window.sessionStorage.setItem(PENDING_OAUTH_KEY, serialized)
  } catch {
    /* Ignore storage restrictions. */
  }
  try {
    window.localStorage.setItem(PENDING_OAUTH_KEY, serialized)
  } catch {
    /* Ignore storage restrictions. */
  }
}

export function clearPendingOAuth(): void {
  try {
    window.sessionStorage.removeItem(PENDING_OAUTH_KEY)
  } catch {
    /* Ignore storage restrictions. */
  }
  try {
    window.localStorage.removeItem(PENDING_OAUTH_KEY)
  } catch {
    /* Ignore storage restrictions. */
  }
}

export function consumePendingOAuthVerifier(): string | null {
  let raw: string | null = null
  try {
    raw = window.sessionStorage.getItem(PENDING_OAUTH_KEY)
  } catch {
    raw = null
  }
  if (!raw) {
    try {
      raw = window.localStorage.getItem(PENDING_OAUTH_KEY)
    } catch {
      raw = null
    }
  }
  clearPendingOAuth()
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PendingOAuth>
    if (
      typeof parsed.verifier !== 'string' ||
      parsed.verifier.length !== 64 ||
      typeof parsed.expiresAt !== 'number' ||
      Date.now() >= parsed.expiresAt ||
      parsed.serverUrl !== getServerUrl()
    ) {
      return null
    }
    return parsed.verifier
  } catch {
    return null
  }
}

export function parseNativeOAuthCallback(rawUrl: string): NativeOAuthCallback | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'dateme:') return null
    if (parsed.hostname !== 'auth') return null
    if (parsed.pathname !== '/callback' && parsed.pathname !== '/callback/') return null
    const ticket = parsed.searchParams.get('ticket')?.trim() ?? ''
    const error = parsed.searchParams.get('auth_error')?.trim() ?? ''
    if (!ticket && !error) return null
    return { rawUrl, ticket, error }
  } catch {
    return null
  }
}

function dispatchCallbackUrl(rawUrl: string): void {
  const parsed = parseNativeOAuthCallback(rawUrl)
  if (!parsed || !rememberProcessedUrl(rawUrl)) return
  if (activeHandlers.size > 0) {
    for (const handler of activeHandlers) handler(parsed)
  } else {
    bufferedCallback = { callback: parsed, receivedAt: Date.now() }
  }
}

export function initNativeOAuthListener(): void {
  if (listenerInitialized || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) {
    return
  }
  listenerInitialized = true
  void App.addListener('appUrlOpen', ({ url }) => {
    if (url) dispatchCallbackUrl(url)
  })
}

export async function startNativeOAuth(startPath: string): Promise<void> {
  initNativeOAuthListener()
  const verifier = randomHex32()
  const challenge = await sha256Hex(verifier)
  savePendingOAuth({
    verifier,
    serverUrl: getServerUrl(),
    expiresAt: Date.now() + PENDING_OAUTH_TTL_MS,
  })
  const target = new URL(resolveApiUrl(startPath), window.location.href)
  target.searchParams.set('client', 'app')
  target.searchParams.set('app_challenge', challenge)
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Browser')) {
    await Browser.open({ url: target.toString(), presentationStyle: 'popover' })
    return
  }
  window.location.assign(target.toString())
}

export async function closeNativeOAuthBrowser(): Promise<void> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Browser')) return
  try {
    await Browser.close()
  } catch {
    /* Browser may already be dismissed. */
  }
}

export function subscribeNativeOAuth(options: {
  onCallback: (callback: NativeOAuthCallback) => void
  onBrowserFinished?: () => void
}): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  initNativeOAuthListener()
  activeHandlers.add(options.onCallback)

  if (bufferedCallback) {
    const pending = bufferedCallback
    bufferedCallback = null
    if (Date.now() - pending.receivedAt < 30_000) {
      options.onCallback(pending.callback)
    }
  }

  if (!launchUrlChecked && Capacitor.isPluginAvailable('App')) {
    launchUrlChecked = true
    void App.getLaunchUrl()
      .then((launch) => {
        if (launch?.url) dispatchCallbackUrl(launch.url)
      })
      .catch(() => undefined)
  }

  let browserHandle: Promise<{ remove: () => Promise<void> }> | null = null
  if (options.onBrowserFinished && Capacitor.isPluginAvailable('Browser')) {
    browserHandle = Browser.addListener('browserFinished', () => {
      options.onBrowserFinished?.()
    })
  }

  return () => {
    activeHandlers.delete(options.onCallback)
    if (browserHandle) {
      void browserHandle.then((handle) => handle.remove()).catch(() => undefined)
    }
  }
}
