import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Keyboard } from '@capacitor/keyboard'
import { Network } from '@capacitor/network'
import { SplashScreen } from '@capacitor/splash-screen'

let shellInitialized = false
let splashHidden = false

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform()
}

export function getPlatformName(): string {
  return Capacitor.getPlatform()
}

export function initNativeShell(): () => void {
  const cleanups: Array<() => void> = []
  if (!Capacitor.isNativePlatform()) return () => {}

  if (!shellInitialized) {
    shellInitialized = true
    if (Capacitor.isPluginAvailable('SystemBars')) {
      void SystemBars.setStyle({
        style: SystemBarsStyle.Dark,
        bar: SystemBarType.StatusBar,
      }).catch(() => undefined)
      void SystemBars.setStyle({
        style: SystemBarsStyle.Light,
        bar: SystemBarType.NavigationBar,
      }).catch(() => undefined)
    }
  }

  if (Capacitor.isPluginAvailable('Keyboard')) {
    const setHeight = (height: number) => {
      document.documentElement.style.setProperty('--kb-height', `${Math.max(0, Math.round(height))}px`)
    }
    const handles: Array<Promise<{ remove: () => Promise<void> }>> = [
      Keyboard.addListener('keyboardWillShow', (info) => setHeight(info.keyboardHeight)),
      Keyboard.addListener('keyboardDidShow', (info) => setHeight(info.keyboardHeight)),
      Keyboard.addListener('keyboardWillHide', () => setHeight(0)),
      Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
    ]
    cleanups.push(() => {
      setHeight(0)
      for (const promise of handles) {
        void promise.then((handle) => handle.remove()).catch(() => undefined)
      }
    })
  }

  return () => {
    for (const cleanup of cleanups) cleanup()
  }
}

export async function hideSplashScreen(): Promise<void> {
  if (splashHidden) return
  splashHidden = true
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('SplashScreen')) return
  try {
    await SplashScreen.hide({ fadeOutDuration: 220 })
  } catch {
    /* Splash screen may already be hidden. */
  }
}

export function hapticSelection(): void {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Haptics')) return
  void Haptics.selectionChanged().catch(() => undefined)
}

export function hapticImpact(style: 'light' | 'medium' = 'light'): void {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Haptics')) return
  void Haptics.impact({
    style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
  }).catch(() => undefined)
}

export function hapticNotification(kind: 'success' | 'warning' | 'error' = 'success'): void {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Haptics')) return
  const type =
    kind === 'error'
      ? NotificationType.Error
      : kind === 'warning'
        ? NotificationType.Warning
        : NotificationType.Success
  void Haptics.notification({ type }).catch(() => undefined)
}

export function subscribeNetworkStatus(onChange: (connected: boolean) => void): () => void {
  let active = true
  const notify = (connected: boolean) => {
    if (active) onChange(connected)
  }

  const handleOnline = () => notify(true)
  const handleOffline = () => notify(false)
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)

  let nativeHandle: Promise<{ remove: () => Promise<void> }> | null = null
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Network')) {
    void Network.getStatus()
      .then((status) => notify(status.connected))
      .catch(() => undefined)
    nativeHandle = Network.addListener('networkStatusChange', (status) => {
      notify(status.connected)
    })
  } else if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    notify(navigator.onLine)
  }

  return () => {
    active = false
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
    if (nativeHandle) {
      void nativeHandle.then((handle) => handle.remove()).catch(() => undefined)
    }
  }
}

export function registerHardwareBackButton(handler: () => boolean): () => void {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) {
    return () => {}
  }
  const handlePromise = App.addListener('backButton', () => {
    const handled = handler()
    if (!handled) {
      void App.minimizeApp().catch(() => undefined)
    }
  })
  return () => {
    void handlePromise.then((handle) => handle.remove()).catch(() => undefined)
  }
}

export function subscribeAppResume(onResume: () => void): () => void {
  const onVisibility = () => {
    if (!document.hidden) onResume()
  }
  document.addEventListener('visibilitychange', onVisibility)

  let nativeHandle: Promise<{ remove: () => Promise<void> }> | null = null
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('App')) {
    nativeHandle = App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) onResume()
    })
  }

  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    if (nativeHandle) {
      void nativeHandle.then((handle) => handle.remove()).catch(() => undefined)
    }
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Browser')) {
    try {
      await Browser.open({ url, presentationStyle: 'popover' })
      return
    } catch {
      /* Fall back to window.open if native browser fails. */
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
