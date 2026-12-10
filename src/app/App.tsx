import {
  Bell,
  CalendarDays,
  Inbox,
  Plus,
  Search,
  Sparkles,
  UserRound,
  UsersRound,
  WifiOff,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createRealtimeConnection, type RealtimeConnection } from '../api/realtime'
import type { Activity, BookingSummary, Proposal, RealtimeEvent, Snapshot } from '../api/types'
import { PullToRefresh } from '../components/PullToRefresh'
import {
  Avatar,
  BottomSheet,
  Brand,
  Button,
  Field,
  LanguageToggle,
  Notice,
  Status,
} from '../components/ui'
import { CalendarSprite } from '../features/assistant/CalendarSprite'
import { Auth } from '../features/auth/Auth'
import { ActivityDetails, BookingDetails, ProposalDetails } from '../features/bookings/BookingDetails'
import {
  AvailabilityForm,
  DeleteActivityForm,
  EventForm,
  ProposalForm,
  VisibilityForm,
} from '../features/bookings/BookingForms'
import { Bookings, type BookingView } from '../features/bookings/Bookings'
import { Calendar } from '../features/calendar/Calendar'
import { Friends, InviteForm, type FriendsView } from '../features/friends/Friends'
import { Notifications } from '../features/notifications/Notifications'
import { Settings, type SettingsSection } from '../features/settings/Settings'
import { useI18n } from '../lib/i18n'
import {
  displayName,
  friendsOf,
  isFriend,
  isParticipant,
  matchesPerson,
  nameOf,
  otherPerson,
  pendingCount,
  pendingInviteCount,
  person as personById,
} from '../lib/snapshot'
import { monthFor, rangeLabel, zonedParts } from '../lib/time'
import {
  checkNotificationPermission,
  hasSeenNotificationPrompt,
  initSystemNotifications,
  isAppInForeground,
  markNotificationPromptSeen,
  requestNotificationPermission,
  showSystemNotification,
  type NotificationTapPayload,
} from '../native/notifications'
import {
  hapticNotification,
  hapticSelection,
  initNativeShell,
  registerHardwareBackButton,
  subscribeAppResume,
} from '../native/platform'
import { initNativeOAuthListener } from '../native/oauth'
import {
  getCachedPushToken,
  getPushPlatform,
  initPushNotifications,
  registerPushDevice,
  syncPushTokenWithBackend,
} from '../native/push'
import { hasNativeWebSocket, NativeWebSocket } from '../native/websocket'
import { useWorkspace } from './useWorkspace'

const tabs = [
  { id: 'calendar', icon: CalendarDays },
  { id: 'bookings', icon: Inbox },
  { id: 'friends', icon: UsersRound },
  { id: 'messages', icon: Bell },
  { id: 'settings', icon: UserRound },
] as const

type Route = (typeof tabs)[number]['id']

type Overlay =
  | { type: 'search' | 'availability' | 'invite' }
  | { type: 'activity' | 'edit-activity' | 'delete-activity'; id: string; calendar: string }
  | { type: 'booking' | 'proposal'; id: string }
  | { type: 'event'; kind: 'activity' | 'booking'; owner?: string; day?: string; time?: string }
  | { type: 'visibility'; id: string; calendar?: string; booking?: string }
  | { type: 'new-proposal'; booking: string; kind: 'change' | 'cancel' }

const initialRoute = (): Route => {
  const hash = location.hash.replace(/^#/, '')
  const match = tabs.find((tab) => tab.id === hash)?.id
  if (match) return match
  if (location.pathname === '/settings') return 'settings'
  return 'calendar'
}

function SearchSheet({
  state,
  zone,
  onClose,
  onPerson,
  onBooking,
}: {
  state: Snapshot
  zone: string
  onClose: () => void
  onPerson: (id: string) => void
  onBooking: (booking: BookingSummary) => void
}) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const term = query.trim().toLocaleLowerCase()
  const matches = (input: string) => input.toLocaleLowerCase().includes(term)
  const friends = friendsOf(state).filter((friend) => matchesPerson(friend, term))
  const bookings = state.bookings.filter(
    (booking) =>
      isParticipant(state, booking) &&
      (matches(booking.title) || matchesPerson(personById(state, otherPerson(state, booking)), term)),
  )
  return (
    <BottomSheet title={t.search.title} description={t.search.description} fullHeight onClose={onClose}>
      <div className="sheet-stack">
        <Field label={t.search.fieldLabel}>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.search.placeholder}
          />
        </Field>
        <h3 className="group-heading">{t.search.friendsHeading}</h3>
        <div className="search-list">
          {friends.map((friend) => {
            const label = displayName(friend, locale)
            const hasAlias = Boolean(friend.alias?.trim())
            return (
              <button
                type="button"
                className="search-row"
                key={friend.id}
                onClick={() => onPerson(friend.id)}
              >
                <Avatar name={label} size="sm" />
                <span className="search-row-person">
                  <strong>{label}</strong>
                  {hasAlias && <small>{friend.name}</small>}
                </span>
              </button>
            )
          })}
          {!friends.length && <p className="muted">{t.search.noFriends}</p>}
        </div>
        <h3 className="group-heading">{t.search.bookingsHeading}</h3>
        <div className="search-list">
          {bookings.map((booking) => (
            <button
              type="button"
              className="search-row search-row--booking"
              key={booking.id}
              onClick={() => onBooking(booking)}
            >
              <div>
                <strong>{booking.title}</strong>
                <small className="mono">{rangeLabel(booking, zone, true, locale)}</small>
              </div>
              <Status status={booking.status} />
            </button>
          ))}
          {!bookings.length && <p className="muted">{t.search.noBookings}</p>}
        </div>
      </div>
    </BottomSheet>
  )
}

function SignedIn({ workspace, state }: { workspace: ReturnType<typeof useWorkspace>; state: Snapshot }) {
  const { locale, t, toggleLocale } = useI18n()
  const [route, setRoute] = useState<Route>(initialRoute)
  const [targetId, setTarget] = useState(state.viewer)
  const [bookingView, setBookingView] = useState<BookingView>('inbox')
  const [friendView, setFriendView] = useState<FriendsView>('friends')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(null)
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [spriteOpen, setSpriteOpen] = useState(false)
  const [notifPromptOpen, setNotifPromptOpen] = useState(false)
  const [notifPromptBusy, setNotifPromptBusy] = useState(false)
  const [notifPromptDenied, setNotifPromptDenied] = useState(false)
  const [liveAlert, setLiveAlert] = useState<RealtimeEvent | null>(null)
  const mainRef = useRef<HTMLElement>(null)
  const realtimeRef = useRef<RealtimeConnection | null>(null)
  const workspaceRef = useRef(workspace)
  const stateRef = useRef(state)
  const previousLocale = useRef(locale)
  const promptedViewerRef = useRef('')
  const uploadedPushKeyRef = useRef('')
  const seenAlertIdsRef = useRef<string[]>([])

  workspaceRef.current = workspace
  stateRef.current = state

  const rememberAlertId = (id?: string) => {
    if (!id) return true
    const list = seenAlertIdsRef.current
    if (list.includes(id)) return false
    list.push(id)
    if (list.length > 200) list.shift()
    return true
  }

  const {
    action,
    now,
    reading,
    refresh,
    working,
    online,
    usingCache,
    clear,
    setToast,
    loadBooking,
    loadBookings,
    loadCalendar,
    loadFriends,
    loadNotifications,
    loadSettings,
    setActive,
  } = workspace

  const zone = state.timezone
  const target = isFriend(state, targetId) ? targetId : state.viewer
  const selfCalendar = target === state.viewer
  const dismiss = () => setOverlay(null)

  const tabLabels: Record<Route, string> = {
    calendar: t.nav.calendar,
    bookings: t.nav.bookings,
    friends: t.nav.friends,
    messages: t.nav.messages,
    settings: t.nav.me,
  }

  const navBadges: Partial<Record<Route, { count: number; description: string }>> = {
    bookings: { count: pendingCount(state), description: t.nav.pendingBadge },
    friends: { count: pendingInviteCount(state), description: t.nav.pendingInvitesBadge },
    messages: { count: state.counts.unreadMessages, description: t.nav.unreadBadge },
  }

  useEffect(() => {
    if (previousLocale.current === locale) return
    previousLocale.current = locale
    void refresh(undefined, true)
  }, [locale, refresh])

  useEffect(() => {
    function onHash() {
      const next = initialRoute()
      setRoute(next)
      setOverlay(null)
      if (next !== 'settings') setSettingsSection(null)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    switch (route) {
      case 'calendar':
        setActive({ route, owner: target, month: state.month })
        void loadCalendar(target, state.month)
        break
      case 'bookings':
        setActive({ route })
        void loadBookings()
        break
      case 'friends':
        setActive({ route })
        void loadFriends()
        break
      case 'messages':
        setActive({ route })
        void loadNotifications()
        break
      case 'settings':
        setActive({ route })
        void loadSettings()
        break
    }
  }, [loadBookings, loadCalendar, loadFriends, loadNotifications, loadSettings, route, setActive, target])

  const openNotificationTargetRef = useRef<(payload: NotificationTapPayload) => void>(() => {})

  useEffect(() => {
    const cleanupLocal = initSystemNotifications((payload) => {
      openNotificationTargetRef.current(payload)
    }, locale)
    const cleanupPush = initPushNotifications({
      onToken: (token, platform) => {
        const viewer = stateRef.current.viewer
        const csrf = stateRef.current.csrf
        const key = `${viewer}:${platform}:${token}`
        if (!csrf || uploadedPushKeyRef.current === key) return
        void syncPushTokenWithBackend(token, platform, csrf).then((ok) => {
          if (ok) uploadedPushKeyRef.current = key
        })
      },
      onForegroundMessage: (event) => {
        void workspaceRef.current.syncRealtime(event.scopes, event.bookingId)
        if (
          stateRef.current.notificationsEnabled.system &&
          rememberAlertId(event.id)
        ) {
          hapticNotification('success')
          setLiveAlert(event)
        }
      },
      onTap: (payload) => {
        openNotificationTargetRef.current(payload)
      },
    })
    if (!hasNativeWebSocket()) {
      return () => {
        cleanupLocal()
        cleanupPush()
      }
    }
    let active = true
    void NativeWebSocket.consumePendingTap()
      .then(({ tap }) => {
        if (active && tap) openNotificationTargetRef.current(tap)
      })
      .catch(() => undefined)
    const tapHandle = NativeWebSocket.addListener('notificationTap', (payload) => {
      openNotificationTargetRef.current(payload)
    })
    return () => {
      active = false
      cleanupLocal()
      cleanupPush()
      void tapHandle.then((handle) => handle.remove()).catch(() => undefined)
    }
  }, [locale])

  // Register FCM token with backend whenever system notifications are enabled.
  useEffect(() => {
    if (!online || !state.csrf || !state.notificationsEnabled.system) return
    void registerPushDevice(locale)
    const cached = getCachedPushToken()
    const platform = getPushPlatform()
    if (cached && platform) {
      const key = `${state.viewer}:${platform}:${cached}`
      if (uploadedPushKeyRef.current !== key) {
        void syncPushTokenWithBackend(cached, platform, state.csrf).then((ok) => {
          if (ok) uploadedPushKeyRef.current = key
        })
      }
    }
  }, [online, state.viewer, Boolean(state.csrf), state.notificationsEnabled.system, locale])

  // Real-time WebSocket connection (replaces 30s browser polling in the app).
  useEffect(() => {
    if (!online || !state.csrf) return
    const connection = createRealtimeConnection({
      getCsrf: () => stateRef.current.csrf,
      isOnline: () => workspaceRef.current.online,
      onEvent: (event, handledByNative) => {
        void workspaceRef.current.syncRealtime(event.scopes, event.bookingId)
        if (event.type === 'notification' && event.notify && stateRef.current.notificationsEnabled.system) {
          if (!rememberAlertId(event.id)) return
          if (!isAppInForeground()) {
            if (!handledByNative) {
              void showSystemNotification(event, (payload) => openNotificationTargetRef.current(payload))
            }
          } else {
            hapticNotification('success')
            setLiveAlert(event)
          }
        }
      },
      onReconnect: () => {
        void workspaceRef.current.refresh(undefined, true)
      },
      onAuthExpired: () => {
        workspaceRef.current.clear()
      },
    })
    realtimeRef.current = connection
    return () => {
      connection.stop()
      if (realtimeRef.current === connection) {
        realtimeRef.current = null
      }
    }
  }, [online, state.viewer, Boolean(state.csrf)])

  useEffect(() => {
    if (!liveAlert) return
    const timer = window.setTimeout(() => setLiveAlert(null), 5000)
    return () => window.clearTimeout(timer)
  }, [liveAlert])

  // Prompt new users on the home screen to authorize and enable system notifications.
  useEffect(() => {
    if (route !== 'calendar' || usingCache || !state.csrf) return
    if (promptedViewerRef.current === state.viewer) return
    if (hasSeenNotificationPrompt(state.viewer)) {
      promptedViewerRef.current = state.viewer
      return
    }
    let cancelled = false
    void checkNotificationPermission().then((permission) => {
      if (cancelled) return
      promptedViewerRef.current = state.viewer
      if (permission === 'unsupported') {
        markNotificationPromptSeen(state.viewer)
        return
      }
      if (!stateRef.current.notificationsEnabled.system || permission === 'prompt') {
        setNotifPromptDenied(false)
        setNotifPromptOpen(true)
      } else {
        markNotificationPromptSeen(state.viewer)
      }
    })
    return () => {
      cancelled = true
    }
  }, [route, usingCache, state.csrf, state.viewer])

  useEffect(() => {
    return subscribeAppResume(() => {
      realtimeRef.current?.reconnectNow()
      void workspaceRef.current.refresh(undefined, true)
    })
  }, [])

  // Android hardware back button handling:
  // Permission prompt -> Sprite sheet -> Modal sheet -> Settings sub-page -> Calendar tab -> Own calendar -> Minimize app
  useEffect(() => {
    return registerHardwareBackButton(() => {
      if (notifPromptOpen) {
        if (!notifPromptBusy) {
          markNotificationPromptSeen(state.viewer)
          setNotifPromptOpen(false)
        }
        return true
      }
      if (spriteOpen) {
        setSpriteOpen(false)
        return true
      }
      if (overlay) {
        setOverlay(null)
        return true
      }
      if (route === 'settings' && settingsSection !== null) {
        setSettingsSection(null)
        return true
      }
      if (route !== 'calendar') {
        navigate('calendar')
        return true
      }
      if (!selfCalendar) {
        setTarget(state.viewer)
        return true
      }
      return false
    })
  }, [notifPromptOpen, notifPromptBusy, spriteOpen, overlay, route, settingsSection, selfCalendar, state.viewer])

  function navigate(next: Route) {
    if (next !== route) {
      hapticSelection()
      history.replaceState(null, '', `/#${next}`)
      setRoute(next)
    }
    if (next === 'settings' && route === 'settings') {
      setSettingsSection(null)
    }
    if (next === 'calendar' && route === 'calendar') {
      setTarget(state.viewer)
    }
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function viewCalendar(id: string) {
    setTarget(id)
    dismiss()
    navigate('calendar')
  }

  async function openBooking(id: string) {
    const booking = await loadBooking(id)
    if (booking) setOverlay({ type: 'booking', id })
    else setToast(t.app.cannotLoadBooking)
  }

  openNotificationTargetRef.current = (payload: NotificationTapPayload) => {
    dismiss()
    setSpriteOpen(false)
    setLiveAlert(null)
    if (payload.bookingId) {
      navigate('bookings')
      void openBooking(payload.bookingId)
      return
    }
    if (payload.route === 'friends') {
      setFriendView(payload.event === 'friend_invited' ? 'invites' : 'friends')
      navigate('friends')
      return
    }
    if (payload.route) {
      navigate(payload.route)
      return
    }
    navigate('messages')
  }

  async function handleAuthorizeSystemNotifications() {
    if (notifPromptBusy) return
    setNotifPromptBusy(true)
    setNotifPromptDenied(false)
    try {
      const permission = await requestNotificationPermission()
      markNotificationPromptSeen(state.viewer)
      if (permission === 'granted') {
        if (!state.notificationsEnabled.system) {
          await action(
            '/api/preferences/notifications',
            { systemNotifications: true },
            t.settings.systemEnabledToast,
          )
        } else {
          setToast(t.settings.systemEnabledToast)
        }
        setNotifPromptOpen(false)
      } else {
        setNotifPromptDenied(true)
      }
    } catch {
      setToast(t.app.fallbackError)
    } finally {
      setNotifPromptBusy(false)
    }
  }

  function openActivity(activity: Activity) {
    if (
      activity.readable &&
      activity.bookingId &&
      (activity.owner === state.viewer || activity.requester === state.viewer)
    ) {
      void openBooking(activity.bookingId)
    } else {
      setOverlay({ type: 'activity', id: activity.id, calendar: target })
    }
  }

  async function openProposal(proposal: Proposal) {
    if (await loadBooking(proposal.booking)) setOverlay({ type: 'proposal', id: proposal.id })
  }

  function openEvent(kind: 'activity' | 'booking', owner?: string, day?: string, time?: string) {
    if (kind === 'booking' && !friendsOf(state).length) {
      setToast(t.app.inviteFriendFirst)
      dismiss()
      navigate('friends')
      return
    }
    setOverlay({ type: 'event', kind, owner, day, time })
  }

  function renderOverlay() {
    if (!overlay) return null
    const common = { state, zone, now, action, onClose: dismiss }
    const findBooking = (id: string) => state.bookingDetails[id]
    const findActivity = (calendar: string, id: string) =>
      state.calendars[calendar]?.find((item) => item.id === id)

    switch (overlay.type) {
      case 'search':
        return (
          <SearchSheet
            {...common}
            onPerson={viewCalendar}
            onBooking={(booking) => void openBooking(booking.id)}
          />
        )
      case 'availability':
        return <AvailabilityForm {...common} />
      case 'invite':
        return (
          <InviteForm
            {...common}
            onSent={() => {
              setFriendView('invites')
              navigate('friends')
            }}
          />
        )
      case 'event':
        return (
          <EventForm
            key={overlay.kind}
            {...common}
            type={overlay.kind}
            owner={overlay.owner}
            day={overlay.day}
            time={overlay.time}
            onSaved={() => {
              if (overlay.kind === 'booking') {
                setBookingView('sent')
                navigate('bookings')
                dismiss()
              } else {
                viewCalendar(state.viewer)
              }
            }}
          />
        )
      case 'activity': {
        const { calendar, id } = overlay
        const activity = findActivity(calendar, id)
        if (activity) {
          return (
            <ActivityDetails
              {...common}
              activity={activity}
              onVisibility={() => setOverlay({ type: 'visibility', id, calendar })}
              onChooseTime={() => openEvent('booking', calendar)}
              onEdit={() => setOverlay({ type: 'edit-activity', id, calendar })}
              onDelete={() => setOverlay({ type: 'delete-activity', id, calendar })}
            />
          )
        }
        break
      }
      case 'edit-activity':
      case 'delete-activity': {
        const { id, calendar } = overlay
        const activity = findActivity(calendar, id)
        if (!activity?.readable || activity.owner !== state.viewer || activity.bookingId) break
        const onClose = () => setOverlay({ type: 'activity', id, calendar })
        if (overlay.type === 'edit-activity') {
          return (
            <EventForm {...common} type="activity" activity={activity} onClose={onClose} onSaved={dismiss} />
          )
        }
        return <DeleteActivityForm {...common} activity={activity} onClose={onClose} onDeleted={dismiss} />
      }
      case 'booking': {
        const booking = findBooking(overlay.id)
        if (booking) {
          return (
            <BookingDetails
              {...common}
              booking={booking}
              onVisibility={() =>
                setOverlay({ type: 'visibility', id: `activity-${booking.id}`, booking: booking.id })
              }
              onProposal={openProposal}
              onNewProposal={(kind) => setOverlay({ type: 'new-proposal', booking: booking.id, kind })}
            />
          )
        }
        break
      }
      case 'proposal': {
        const proposal = state.proposals.find(
          (item) => item.id === overlay.id && (item.from === state.viewer || item.to === state.viewer),
        )
        const booking = proposal && findBooking(proposal.booking)
        if (proposal && booking) {
          return (
            <ProposalDetails
              {...common}
              proposal={proposal}
              booking={booking}
              onBack={() => void openBooking(booking.id)}
            />
          )
        }
        break
      }
      case 'visibility': {
        const item = overlay.calendar
          ? findActivity(overlay.calendar, overlay.id)
          : overlay.booking
            ? findBooking(overlay.booking)
            : undefined
        if (item?.owner === state.viewer && (!('readable' in item) || item.readable)) {
          return <VisibilityForm {...common} item={item} id={overlay.id} />
        }
        break
      }
      case 'new-proposal': {
        const booking = findBooking(overlay.booking)
        if (booking?.status === 'confirmed') {
          return <ProposalForm {...common} booking={booking} kind={overlay.kind} />
        }
        break
      }
    }

    return (
      <BottomSheet title={t.app.recordUpdatedTitle} description={t.app.recordUpdatedDesc} onClose={dismiss}>
        <Button className="btn--block" onClick={dismiss}>
          {t.app.close}
        </Button>
      </BottomSheet>
    )
  }

  const headerTitle =
    route === 'calendar'
      ? selfCalendar
        ? null
        : t.calendar.friendCalendar(nameOf(state, target, locale))
      : tabLabels[route]

  // Context-aware Floating Action Button (FAB)
  const fabConfig =
    route === 'calendar'
      ? {
          label: selfCalendar ? t.nav.fabAddActivity : t.nav.fabBookFriend,
          onClick: () => openEvent(selfCalendar ? 'activity' : 'booking', target),
        }
      : route === 'bookings'
        ? {
            label: t.nav.fabNewBooking,
            onClick: () => openEvent('booking', target),
          }
        : route === 'friends'
          ? {
              label: t.nav.fabInviteFriend,
              onClick: () => setOverlay({ type: 'invite' }),
            }
          : null

  return (
    <div className="mobile-shell">
      <header className="mobile-header">
        <div className="mobile-header-inner">
          {headerTitle ? (
            <h1 className="header-title">{headerTitle}</h1>
          ) : (
            <button
              type="button"
              className="brand-btn"
              onClick={() => viewCalendar(state.viewer)}
            >
              <Brand compact />
            </button>
          )}

          <div className="header-tools">
            <Button
              variant="quiet"
              className="icon-btn sprite-header-btn"
              aria-label={t.nav.spriteAria}
              onClick={() => {
                hapticSelection()
                setSpriteOpen(true)
              }}
            >
              <Sparkles size={19} aria-hidden="true" />
            </Button>
            <Button
              variant="quiet"
              className="icon-btn"
              aria-label={t.nav.searchAria}
              onClick={() => {
                hapticSelection()
                void loadBookings().then((result) => {
                  if (result) setOverlay({ type: 'search' })
                })
              }}
            >
              <Search size={19} aria-hidden="true" />
            </Button>
            <LanguageToggle onToggle={() => toggleLocale()} />
          </div>
        </div>
      </header>

      {(!online || usingCache) && (
        <div className="offline-bar" role="status">
          <WifiOff size={15} aria-hidden="true" />
          <span>{t.app.offlineBanner}</span>
        </div>
      )}

      <main
        className="mobile-main"
        id="main-content"
        ref={mainRef}
        aria-busy={reading || working}
      >
        <PullToRefresh
          refreshing={reading}
          disabled={working}
          onRefresh={() => refresh()}
        >
          <div className="mobile-content">
            {workspace.error && (
              <Notice error>
                <span>{workspace.error}</span>
                <Button variant="quiet" onClick={() => void refresh()}>
                  {t.app.retry}
                </Button>
              </Notice>
            )}

            {route === 'calendar' && state.calendarOwner === target && (
              <Calendar
                {...{ state, zone, now, target }}
                busy={reading || working}
                onMonth={(month) => {
                  if (month !== state.month) {
                    setActive({ route: 'calendar', owner: target, month })
                    void loadCalendar(target, month)
                  }
                }}
                onTarget={setTarget}
                onActivity={openActivity}
                onSlot={(day, time) =>
                  openEvent(selfCalendar ? 'activity' : 'booking', target, day, time)
                }
                onAvailability={() => setOverlay({ type: 'availability' })}
                onBooking={(booking) => void openBooking(booking.id)}
              />
            )}

            {route === 'bookings' && workspace.loaded.bookings && (
              <Bookings
                {...{ state, zone, action }}
                view={bookingView}
                setView={setBookingView}
                onOpen={(booking) => void openBooking(booking.id)}
                onProposal={(proposal) => void openProposal(proposal)}
              />
            )}

            {route === 'friends' && workspace.loaded.friends && (
              <Friends
                {...{ state, action }}
                view={friendView}
                setView={setFriendView}
                onCalendar={viewCalendar}
              />
            )}

            {route === 'messages' && workspace.loaded.messages && (
              <Notifications
                {...{ state, zone, action }}
                onBooking={(id) => void openBooking(id)}
              />
            )}

            {route === 'settings' && workspace.loaded.settings && (
              <Settings
                {...{ state, zone, action }}
                section={settingsSection}
                onSectionChange={setSettingsSection}
                onSessionExpired={clear}
                onServerChanged={() => void refresh()}
              />
            )}

            {((route === 'calendar' && state.calendarOwner !== target) ||
              (route !== 'calendar' && !workspace.loaded[route])) && (
              <div className="loading-card card" role="status">
                {t.app.loadingPage}
              </div>
            )}
          </div>
        </PullToRefresh>
      </main>

      {fabConfig && !overlay && !spriteOpen && (
        <button
          type="button"
          className="fab"
          aria-label={fabConfig.label}
          onClick={() => {
            hapticSelection()
            fabConfig.onClick()
          }}
        >
          <Plus size={22} strokeWidth={2.5} aria-hidden="true" />
          <span className="fab-label">{fabConfig.label}</span>
        </button>
      )}

      <nav className="mobile-tabbar" aria-label={t.nav.mainAria}>
        {tabs.map(({ id, icon: Icon }) => {
          const label = tabLabels[id]
          const badge = navBadges[id]
          const active = route === id
          return (
            <button
              key={id}
              type="button"
              className={`tabbar-item${active ? ' is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              aria-label={
                badge && badge.count > 0
                  ? t.nav.badgeAria(label, badge.count, badge.description)
                  : label
              }
              onClick={() => {
                dismiss()
                setSpriteOpen(false)
                navigate(id)
              }}
            >
              <span className="tabbar-icon-wrap">
                <Icon size={21} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                {badge && badge.count > 0 && (
                  <span className="tabbar-badge" aria-hidden="true">
                    {badge.count > 99 ? '99+' : badge.count}
                  </span>
                )}
              </span>
              <span className="tabbar-label">{label}</span>
            </button>
          )
        })}
      </nav>

      {renderOverlay()}

      {notifPromptOpen && (
        <BottomSheet
          title={t.settings.onboardingNotifTitle}
          description={t.settings.onboardingNotifDesc}
          busy={notifPromptBusy}
          onClose={() => {
            markNotificationPromptSeen(state.viewer)
            setNotifPromptOpen(false)
          }}
        >
          <div className="sheet-stack">
            <div className="notif-onboarding-hero" aria-hidden="true">
              <span className="notif-onboarding-icon">
                <Bell size={26} />
              </span>
            </div>
            {notifPromptDenied && <Notice error>{t.settings.onboardingNotifDenied}</Notice>}
            <div className="sheet-actions">
              <Button
                variant="secondary"
                disabled={notifPromptBusy}
                onClick={() => {
                  markNotificationPromptSeen(state.viewer)
                  setNotifPromptOpen(false)
                }}
              >
                {t.settings.onboardingNotifLater}
              </Button>
              <Button
                variant="primary"
                disabled={notifPromptBusy}
                onClick={() => void handleAuthorizeSystemNotifications()}
              >
                {notifPromptBusy ? t.app.working : t.settings.onboardingNotifAllow}
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}

      <CalendarSprite
        csrf={state.csrf}
        open={spriteOpen}
        onOpenChange={setSpriteOpen}
        onSessionExpired={clear}
        onSaved={() => refresh(state.month)}
        onCalendar={(start) => {
          setTarget(state.viewer)
          navigate('calendar')
          if (start) void refresh(monthFor(zonedParts(start, zone).day))
        }}
      />

      {liveAlert && (
        <div className="live-alert-host" role="status" aria-live="polite" aria-atomic="true">
          <div className="live-alert-card">
            <button
              type="button"
              className="live-alert-main"
              onClick={() =>
                openNotificationTargetRef.current({
                  route: liveAlert.route,
                  bookingId: liveAlert.bookingId,
                  invitationId: liveAlert.invitationId,
                  event: liveAlert.event,
                })
              }
            >
              <span className="live-alert-icon" aria-hidden="true">
                <Bell size={18} />
              </span>
              <span className="live-alert-text">
                <strong>{liveAlert.title || 'DateMe'}</strong>
                {liveAlert.body && <small>{liveAlert.body}</small>}
              </span>
            </button>
            <button
              type="button"
              className="live-alert-close"
              aria-label={t.app.closeToast}
              onClick={() => setLiveAlert(null)}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {workspace.toast && (
        <div className="toast-host" role="status" aria-live="polite" aria-atomic="true">
          <div className="toast-pill">
            <span>{workspace.toast}</span>
            <button
              type="button"
              className="toast-close"
              aria-label={t.app.closeToast}
              onClick={() => setToast('')}
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function App() {
  const { t } = useI18n()
  const workspace = useWorkspace()

  useEffect(() => {
    initNativeOAuthListener()
    return initNativeShell()
  }, [])

  if (workspace.state) {
    return <SignedIn key={workspace.state.viewer} state={workspace.state} workspace={workspace} />
  }
  if (workspace.state === undefined && !workspace.error) {
    return (
      <main className="boot-screen" role="status">
        <Brand />
        <p>{t.app.opening}</p>
      </main>
    )
  }
  return (
    <Auth
      authenticate={workspace.authenticate}
      completeSession={workspace.completeSession}
      connectionError={workspace.error}
      retry={() => void workspace.refresh()}
    />
  )
}
