export type Range = { start: string; end: string }
export type Person = {
  id: string
  name: string
  alias?: string
  email?: string
  letter?: string
  region?: string
  timezone?: string
}
export type Visibility = {
  publishName: boolean
  publicName?: string
  detailUsers?: string[]
  requester?: string
}
export type Activity = Range & { id: string; owner: string; title: string } & (
  | { readable: false; publishName: boolean }
  | ({ readable: true; bookingId?: string; requesterName?: string; place: string; notes: string } & Visibility)
)
export type BookingStatus = 'pending' | 'confirmed' | 'rejected' | 'withdrawn' | 'cancelled' | 'expired'
export type Version = Range & {
  id: string
  number: number
  title: string
  by: string
  at: string
  previous: string | null
}
export type BookingSummary = Range & {
  id: string
  owner: string
  requester: string
  title: string
  place: string
  status: BookingStatus
  reason: string
  revision: number
}
export type Booking = BookingSummary &
  Visibility & {
    notes: string
    versions: Version[]
    proposal?: Proposal
  }
export type Proposal = {
  id: string
  booking: string
  from: string
  to: string
  base: number
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'expired'
} & (({ kind: 'change' } & Range) | { kind: 'cancel' })
export type Invitation = { id: string; from: string; to: string; status: 'pending' | 'accepted' | 'rejected' }
export type Notice = {
  id: string
  title: string
  body: string
  read: boolean
  email: string
  at: string
  booking: string
}
export type Hours = { enabled: boolean; start: string; end: string }
export type NotificationPreferences = { system: boolean; email: boolean }
export type Preferences = {
  visibility: 'private' | 'public-name'
  defaultAvailability: Hours
  dateOverrides: { day: string; mode: 'closed' | 'custom'; start: string; end: string }[]
  notifications?: NotificationPreferences
}
export type Home = {
  viewer: {
    id: string
    name: string
    timezone: string
    systemNotifications?: boolean
    emailNotifications?: boolean
  }
  csrf: string
  now: string
  members: Person[]
  counts: {
    pendingBookings: number
    pendingInvitations: number
    unreadMessages: number
  }
}
export type CalendarPage = {
  owner: string
  month: string
  week?: string
  activities: Activity[]
  availability: (Range & { id: string })[]
  nextBooking?: BookingSummary
  preferences?: Preferences
}
export type BookingsPage = { bookings: BookingSummary[]; proposals: Proposal[] }
export type FriendsPage = { friends: Person[]; people: Person[]; invitations: Invitation[] }
export type SettingsPage = { person: Person; preferences: Preferences }
export type Snapshot = {
  viewer: string
  csrf: string
  now: string
  timezone: string
  month: string
  people: Person[]
  friendships: [string, string][]
  calendars: Record<string, Activity[]>
  availability: (Range & { id: string; owner: string })[]
  bookings: BookingSummary[]
  bookingDetails: Record<string, Booking>
  proposals: Proposal[]
  invites: Invitation[]
  notifications: Notice[]
  notificationsEnabled: NotificationPreferences
  preferences: Record<string, Preferences>
  counts: Home['counts']
  calendarOwner?: string
  nextBooking?: BookingSummary
}
export type RealtimeScope = 'home' | 'bookings' | 'friends' | 'messages' | 'calendar' | 'settings'
export type RealtimeEvent = {
  type: 'connected' | 'pong' | 'notification' | 'sync'
  event?: string
  id?: string
  title?: string
  body?: string
  bookingId?: string
  invitationId?: string
  route?: 'calendar' | 'bookings' | 'friends' | 'messages' | 'settings'
  notify?: boolean
  scopes?: RealtimeScope[]
  at?: string
}
export type AccessToken = {
  id: string
  name: string
  prefix: string
  scopes: string[]
  status: 'active' | 'expired' | 'revoked'
  created_at: string
  expires_at: string
  last_used_at?: string
  last_version?: string
}
export type TokenSettings = {
  tokens: AccessToken[]
  scopes: string[]
  api_base: string
  skill: { filename: string; version: string; sha256: string }
}
export type TokenEvent = {
  at: string
  method: string
  route: string
  result: string
  request_id: string
  duration_ms: number
}
