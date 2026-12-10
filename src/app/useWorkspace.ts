import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError,
  readBooking,
  readBookings,
  readCalendar,
  readFriends,
  readHome,
  readNotifications,
  readSettings,
  request,
} from '../api/client'
import type { Home, Person, RealtimeScope, Snapshot } from '../api/types'
import { errorMessage, InputError } from '../lib/copy'
import { messagesFor } from '../lib/i18n'
import {
  clearOfflineCache,
  readCalendarCache,
  readHomeCache,
  saveCalendarCache,
  saveHomeCache,
} from '../lib/offlineCache'
import { monthFor, zonedParts } from '../lib/time'
import {
  hapticNotification,
  hideSplashScreen,
  subscribeNetworkStatus,
} from '../native/platform'
import { unregisterPushDevice } from '../native/push'

export type Action = (path: `/api/${string}`, body: object, success?: string, month?: string) => Promise<void>
export type WorkspaceRoute = 'calendar' | 'bookings' | 'friends' | 'messages' | 'settings'

type ActiveResource = { route: WorkspaceRoute; owner?: string; month?: string }

function mergePeople(current: Person[], incoming: Person[]) {
  const people = new Map(current.map((person) => [person.id, person]))
  for (const person of incoming) people.set(person.id, { ...people.get(person.id), ...person })
  return [...people.values()]
}

function initialSnapshot(home: Home): Snapshot {
  const today = zonedParts(home.now, home.viewer.timezone).day
  return {
    viewer: home.viewer.id,
    csrf: home.csrf,
    now: home.now,
    timezone: home.viewer.timezone,
    month: monthFor(today),
    people: home.members,
    friendships: home.members
      .filter((member) => member.id !== home.viewer.id)
      .map((member) => [home.viewer.id, member.id]),
    calendars: {},
    availability: [],
    bookings: [],
    bookingDetails: {},
    proposals: [],
    invites: [],
    notifications: [],
    notificationsEnabled: {
      system: Boolean(home.viewer.systemNotifications),
      email: Boolean(home.viewer.emailNotifications),
    },
    preferences: {},
    counts: home.counts,
  }
}

export function useWorkspace() {
  const [state, setState] = useState<Snapshot | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [working, setWorking] = useState(false)
  const [reading, setReading] = useState(false)
  const [online, setOnline] = useState(true)
  const [usingCache, setUsingCache] = useState(false)
  const [loaded, setLoaded] = useState<Record<WorkspaceRoute, boolean>>({
    calendar: false,
    bookings: false,
    friends: false,
    messages: false,
    settings: false,
  })
  const snapshot = useRef<Snapshot | null>(null)
  const active = useRef<ActiveResource>({ route: 'calendar' })
  const busy = useRef(false)
  const sequences = useRef<Record<string, number>>({})
  const reads = useRef(0)
  const clock = useRef({ instant: Date.now(), sampled: performance.now() })

  const beginRead = (quiet: boolean) => {
    if (quiet) return
    reads.current += 1
    setReading(true)
  }
  const endRead = (quiet: boolean) => {
    if (quiet) return
    reads.current = Math.max(0, reads.current - 1)
    if (reads.current === 0) setReading(false)
  }
  const nextSequence = (key: string) => {
    const next = (sequences.current[key] ?? 0) + 1
    sequences.current[key] = next
    return next
  }
  const currentSequence = (key: string, value: number) => sequences.current[key] === value
  const invalidateReads = () => {
    for (const key of Object.keys(sequences.current)) sequences.current[key] += 1
  }

  const clear = useCallback(() => {
    invalidateReads()
    clearOfflineCache()
    snapshot.current = null
    reads.current = 0
    setState(null)
    setReading(false)
    setUsingCache(false)
    setLoaded({ calendar: false, bookings: false, friends: false, messages: false, settings: false })
    setError('')
    setToast('')
  }, [])

  const update = useCallback((change: (current: Snapshot) => Snapshot) => {
    if (!snapshot.current) return
    const next = change(snapshot.current)
    snapshot.current = next
    setState(next)
  }, [])

  const failed = useCallback(
    (failure: unknown, quiet: boolean) => {
      if (failure instanceof ApiError && failure.status === 401) clear()
      else if (!quiet) setError(errorMessage(failure))
    },
    [clear],
  )

  const refreshHome = useCallback(
    async (quiet = false) => {
      const key = 'home'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const home = await readHome()
        if (!currentSequence(key, sequence)) return
        saveHomeCache(home)
        setUsingCache(false)
        clock.current = { instant: Date.parse(home.now), sampled: performance.now() }
        const current = snapshot.current
        const next =
          current?.viewer === home.viewer.id
            ? {
                ...current,
                csrf: home.csrf,
                now: home.now,
                timezone: home.viewer.timezone,
                month:
                  current.timezone === home.viewer.timezone
                    ? current.month
                    : monthFor(zonedParts(home.now, home.viewer.timezone).day),
                people: mergePeople(current.people, home.members),
                friendships: home.members
                  .filter((member) => member.id !== home.viewer.id)
                  .map((member) => [home.viewer.id, member.id] as [string, string]),
                notificationsEnabled: {
                  system: home.viewer.systemNotifications ?? current.notificationsEnabled.system,
                  email: home.viewer.emailNotifications ?? current.notificationsEnabled.email,
                },
                counts: home.counts,
              }
            : initialSnapshot(home)
        snapshot.current = next
        setState(next)
        setError('')
        return next
      } catch (failure) {
        if (currentSequence(key, sequence)) {
          if (
            !snapshot.current &&
            failure instanceof ApiError &&
            failure.code === 'network_error'
          ) {
            const cachedHome = readHomeCache()
            if (cachedHome) {
              const fallback = initialSnapshot({
                viewer: cachedHome.viewer,
                csrf: '',
                now: cachedHome.now,
                members: cachedHome.members,
                counts: cachedHome.counts,
              })
              const cachedCalendar = readCalendarCache(cachedHome.viewer.id, cachedHome.viewer.id)
              if (cachedCalendar) {
                fallback.month = cachedCalendar.month
                fallback.calendarOwner = cachedCalendar.owner
                fallback.calendars = { [cachedCalendar.owner]: cachedCalendar.activities }
                fallback.availability = cachedCalendar.availability.map((window) => ({
                  ...window,
                  owner: cachedCalendar.owner,
                }))
                fallback.nextBooking = cachedCalendar.nextBooking
                if (cachedCalendar.preferences) {
                  fallback.preferences = { [cachedHome.viewer.id]: cachedCalendar.preferences }
                }
              }
              snapshot.current = fallback
              setState(fallback)
              setUsingCache(true)
              setLoaded((prev) => ({ ...prev, calendar: Boolean(cachedCalendar) }))
              setError('')
              return fallback
            }
          }
          failed(failure, quiet)
        }
      } finally {
        endRead(quiet)
        void hideSplashScreen()
      }
    },
    [failed],
  )

  const loadCalendar = useCallback(
    async (owner: string, month?: string, quiet = false) => {
      const key = 'calendar'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const page = await readCalendar(owner, month)
        if (!currentSequence(key, sequence)) return
        if (snapshot.current && page.owner === snapshot.current.viewer) {
          saveCalendarCache(snapshot.current.viewer, page)
        }
        setUsingCache(false)
        update((current) => ({
          ...current,
          month: page.month || month || current.month,
          calendarOwner: page.owner,
          calendars: { [page.owner]: page.activities },
          availability: page.availability.map((window) => ({ ...window, owner: page.owner })),
          nextBooking: page.nextBooking,
          notificationsEnabled: page.preferences?.notifications ?? current.notificationsEnabled,
          preferences: page.preferences
            ? { ...current.preferences, [current.viewer]: page.preferences }
            : current.preferences,
        }))
        setLoaded((current) => ({ ...current, calendar: true }))
        setError('')
        return page
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const loadBookings = useCallback(
    async (quiet = false) => {
      const key = 'bookings'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const page = await readBookings()
        if (!currentSequence(key, sequence)) return
        update((current) => ({ ...current, bookings: page.bookings, proposals: page.proposals }))
        setLoaded((current) => ({ ...current, bookings: true }))
        setError('')
        return page
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const loadBooking = useCallback(
    async (id: string, quiet = false) => {
      const key = `booking:${id}`
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const booking = await readBooking(id)
        if (!currentSequence(key, sequence)) return
        update((current) => ({
          ...current,
          bookingDetails: { ...current.bookingDetails, [booking.id]: booking },
          proposals: [
            ...current.proposals.filter(
              (proposal) => proposal.booking !== booking.id || proposal.status !== 'pending',
            ),
            ...(booking.proposal ? [booking.proposal] : []),
          ],
        }))
        setError('')
        return booking
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const loadFriends = useCallback(
    async (quiet = false) => {
      const key = 'friends'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const page = await readFriends()
        if (!currentSequence(key, sequence)) return
        update((current) => ({
          ...current,
          people: mergePeople(current.people, [...page.friends, ...page.people]),
          invites: page.invitations,
        }))
        setLoaded((current) => ({ ...current, friends: true }))
        setError('')
        return page
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const loadNotifications = useCallback(
    async (quiet = false) => {
      const key = 'notifications'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const notifications = await readNotifications()
        if (!currentSequence(key, sequence)) return
        update((current) => ({ ...current, notifications }))
        setLoaded((current) => ({ ...current, messages: true }))
        setError('')
        return notifications
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const loadSettings = useCallback(
    async (quiet = false) => {
      const key = 'settings'
      const sequence = nextSequence(key)
      beginRead(quiet)
      try {
        const settings = await readSettings()
        if (!currentSequence(key, sequence)) return
        update((current) => ({
          ...current,
          people: mergePeople(current.people, [settings.person]),
          notificationsEnabled: settings.preferences.notifications ?? current.notificationsEnabled,
          preferences: { ...current.preferences, [current.viewer]: settings.preferences },
        }))
        setLoaded((current) => ({ ...current, settings: true }))
        setError('')
        return settings
      } catch (failure) {
        if (currentSequence(key, sequence)) failed(failure, quiet)
      } finally {
        endRead(quiet)
      }
    },
    [failed, update],
  )

  const setActive = useCallback((resource: ActiveResource) => {
    active.current = resource
  }, [])

  const refreshActive = useCallback(
    async (quiet = false) => {
      const resource = active.current
      switch (resource.route) {
        case 'calendar':
          if (resource.owner) return loadCalendar(resource.owner, resource.month, quiet)
          return
        case 'bookings':
          return loadBookings(quiet)
        case 'friends':
          return loadFriends(quiet)
        case 'messages':
          return loadNotifications(quiet)
        case 'settings':
          return loadSettings(quiet)
      }
    },
    [loadBookings, loadCalendar, loadFriends, loadNotifications, loadSettings],
  )

  const refresh = useCallback(
    async (month?: string, quiet = false) => {
      if (month && active.current.route === 'calendar') active.current.month = month
      const results = await Promise.all([refreshHome(quiet), refreshActive(quiet)])
      return results[0]
    },
    [refreshActive, refreshHome],
  )

  useEffect(() => {
    void refreshHome()
    return () => {
      invalidateReads()
    }
  }, [refreshHome])

  useEffect(() => {
    return subscribeNetworkStatus((connected) => {
      setOnline(connected)
      if (connected && snapshot.current) {
        void refresh(undefined, true)
      }
    })
  }, [refresh])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3800)
    return () => window.clearTimeout(timer)
  }, [toast])

  const action: Action = async (path, body, success, month) => {
    const session = snapshot.current
    if (busy.current || !session) throw new InputError(messagesFor().app.waitForCurrentAction)
    busy.current = true
    setWorking(true)
    try {
      if (path === '/api/auth/logout') {
        await unregisterPushDevice(session.csrf)
      }
      await request(path, body, session.csrf)
      if (snapshot.current?.viewer !== session.viewer) return
      if (path === '/api/auth/logout') {
        hapticNotification('success')
        clear()
      } else {
        if (month && active.current.route === 'calendar') active.current.month = month
        await Promise.all([refreshHome(true), refreshActive()])
        hapticNotification('success')
        if (success) setToast(success)
      }
    } catch (failure) {
      hapticNotification('error')
      if (failure instanceof ApiError && failure.status === 401) clear()
      throw failure
    } finally {
      busy.current = false
      setWorking(false)
    }
  }

  async function completeSession() {
    if (!(await refreshHome())) throw new InputError(messagesFor().app.sessionFailed)
    hapticNotification('success')
  }

  async function authenticate(path: `/api/auth/${string}`, body: object) {
    await request(path, body)
    await completeSession()
  }

  const syncRealtime = useCallback(
    async (scopes?: RealtimeScope[], bookingId?: string) => {
      if (!snapshot.current || busy.current) return
      const tasks: Promise<unknown>[] = []
      if (!scopes || scopes.includes('home')) {
        tasks.push(refreshHome(true))
      }
      const resource = active.current
      const routeMatches = !scopes || scopes.includes(resource.route)
      if (routeMatches) {
        tasks.push(refreshActive(true))
      }
      if (bookingId && snapshot.current.bookingDetails[bookingId]) {
        tasks.push(loadBooking(bookingId, true))
      }
      await Promise.all(tasks)
    },
    [loadBooking, refreshActive, refreshHome],
  )

  return {
    state,
    error,
    toast,
    setToast,
    working,
    reading,
    online,
    usingCache,
    loaded,
    refresh,
    refreshHome,
    loadCalendar,
    loadBookings,
    loadBooking,
    loadFriends,
    loadNotifications,
    loadSettings,
    setActive,
    authenticate,
    completeSession,
    action,
    syncRealtime,
    clear,
    now: clock.current.instant + performance.now() - clock.current.sampled,
  }
}
