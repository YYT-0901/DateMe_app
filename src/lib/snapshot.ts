import type { BookingSummary, Person, Snapshot } from '../api/types'
import { getActiveLocale, messagesFor, type Locale } from './i18n'

export const person = (state: Snapshot, id: string | undefined) => state.people.find((item) => item.id === id)
export const displayName = (
  target: Pick<Person, 'name' | 'alias'> | undefined,
  locale: Locale = getActiveLocale(),
) => target?.alias?.trim() || target?.name || messagesFor(locale).app.unknownUser
export const nameOf = (state: Snapshot, id: string | undefined, locale: Locale = getActiveLocale()) =>
  displayName(person(state, id), locale)
export function matchesPerson(
  target: Pick<Person, 'name' | 'alias' | 'email'> | undefined,
  query: string,
): boolean {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return true
  if (!target) return false
  return [target.alias, target.name, target.email].some((field) =>
    Boolean(field && field.toLocaleLowerCase().includes(term)),
  )
}
export const isFriend = (state: Snapshot, id: string) =>
  id !== state.viewer && state.friendships.some((pair) => pair.includes(state.viewer) && pair.includes(id))
export const friendsOf = (state: Snapshot) => state.people.filter((item) => isFriend(state, item.id))
export const isParticipant = (state: Snapshot, booking: BookingSummary) =>
  booking.owner === state.viewer || booking.requester === state.viewer
export const otherPerson = (state: Snapshot, booking: BookingSummary) =>
  booking.owner === state.viewer ? booking.requester : booking.owner
export const pendingProposal = (state: Snapshot, booking: string) =>
  state.proposals.find((item) => item.booking === booking && item.status === 'pending')
export const pendingCount = (state: Snapshot) => state.counts.pendingBookings
export const pendingInviteCount = (state: Snapshot) => state.counts.pendingInvitations

export function availableFor(state: Snapshot, owner: string, start: number, end: number) {
  let cursor = start
  const windows = state.availability
    .filter((item) => item.owner === owner)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  for (const window of windows) {
    if (Date.parse(window.start) > cursor) break
    cursor = Math.max(cursor, Date.parse(window.end))
    if (cursor >= end) return true
  }
  return false
}
