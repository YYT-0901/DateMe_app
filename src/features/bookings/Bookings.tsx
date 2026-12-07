import { ArrowRight, Clock3, MapPin } from 'lucide-react'
import { useState } from 'react'
import type { BookingSummary, Proposal, Snapshot } from '../../api/types'
import type { Action } from '../../app/useWorkspace'
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  SegmentedControl,
  Status,
} from '../../components/ui'
import { statusLabel } from '../../lib/copy'
import { useI18n } from '../../lib/i18n'
import {
  isParticipant,
  nameOf,
  otherPerson,
  pendingCount,
  pendingProposal,
} from '../../lib/snapshot'
import { monthTileLabel, rangeLabel, zoneLabel, zonedParts } from '../../lib/time'
import { hapticSelection } from '../../native/platform'
import { BookingReplyButtons } from './BookingDetails'

export type BookingView = 'inbox' | 'sent' | 'received' | 'all'
const statuses = ['pending', 'confirmed', 'rejected', 'withdrawn', 'cancelled', 'expired'] as const

export function Bookings({
  state,
  zone,
  view,
  setView,
  action,
  onOpen,
  onProposal,
}: {
  state: Snapshot
  zone: string
  view: BookingView
  setView: (value: BookingView) => void
  action: Action
  onOpen: (booking: BookingSummary) => void
  onProposal: (proposal: Proposal) => void
}) {
  const { locale, t } = useI18n()
  const requestTypes = {
    booking: { label: t.bookings.kindBooking, tone: 'green' },
    change: { label: t.bookings.kindChange, tone: 'blue' },
    cancel: { label: t.bookings.kindCancel, tone: 'red' },
  } as const
  const [filter, setFilter] = useState('all')
  const bookings = state.bookings.filter((booking) => {
    if (!isParticipant(state, booking) || (filter !== 'all' && booking.status !== filter)) return false
    if (view === 'sent') return booking.requester === state.viewer
    if (view === 'received') return booking.owner === state.viewer
    if (view === 'inbox')
      return (
        (booking.owner === state.viewer && booking.status === 'pending') ||
        pendingProposal(state, booking.id)?.to === state.viewer
      )
    return true
  })
  const pending = pendingCount(state)

  return (
    <div className="page-stack">
      <div className="sticky-filters">
        <SegmentedControl
          label={t.bookings.categoryLabel}
          value={view}
          onChange={(next) => {
            setFilter('all')
            setView(next)
          }}
          options={[
            ['inbox', t.bookings.tabInbox(pending)],
            ['sent', t.bookings.tabSent],
            ['received', t.bookings.tabReceived],
            ['all', t.bookings.tabAll],
          ]}
        />
        <div className="chip-scroller" role="group" aria-label={t.bookings.statusFilterAria}>
          <button
            type="button"
            className={`filter-chip${filter === 'all' ? ' is-active' : ''}`}
            aria-pressed={filter === 'all'}
            onClick={() => {
              hapticSelection()
              setFilter('all')
            }}
          >
            {t.bookings.allStatuses}
          </button>
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              className={`filter-chip${filter === status ? ' is-active' : ''}`}
              aria-pressed={filter === status}
              onClick={() => {
                hapticSelection()
                setFilter(status)
              }}
            >
              {statusLabel(status, locale)}
            </button>
          ))}
        </div>
        <p className="list-summary">{t.bookings.countSummary(bookings.length, zoneLabel(zone, locale))}</p>
      </div>

      <div className="record-list">
        {bookings.map((booking) => {
          const date = zonedParts(booking.start, zone).day
          const proposal = pendingProposal(state, booking.id)
          const requestKind = view === 'inbox' ? (proposal?.kind ?? 'booking') : undefined
          const requestType = requestKind ? requestTypes[requestKind] : undefined
          const other = nameOf(state, otherPerson(state, booking), locale)
          return (
            <article
              className="card booking-card"
              key={booking.id}
              data-booking={booking.id}
              data-request-kind={requestKind}
            >
              <div className="booking-card-head">
                <div className="date-tile">
                  <small>{monthTileLabel(date, locale)}</small>
                  <strong>{date.slice(8)}</strong>
                </div>
                <div className="booking-card-info">
                  <div className="booking-card-title-row">
                    <h2>
                      <button
                        type="button"
                        className="title-link"
                        onClick={() => onOpen(booking)}
                      >
                        {booking.title}
                      </button>
                    </h2>
                  </div>
                  <div className="badge-row">
                    {requestType && <Badge tone={requestType.tone}>{requestType.label}</Badge>}
                    {view !== 'inbox' && <Status status={booking.status} />}
                    {booking.revision > 0 && <Badge tone="blue">v{booking.revision}</Badge>}
                  </div>
                </div>
              </div>

              <div className="booking-card-meta">
                <span>
                  <Avatar name={other} size="sm" />
                  {other} · {booking.owner === state.viewer ? t.bookings.theyBookedMe : t.bookings.iBookedThem}
                </span>
                <span>
                  <Clock3 size={14} aria-hidden="true" />
                  <span className="mono">{rangeLabel(booking, zone, true, locale)}</span>
                </span>
                <span>
                  <MapPin size={14} aria-hidden="true" />
                  {booking.place || t.bookings.locationTbd}
                </span>
              </div>

              {proposal && (
                <p className="record-note">
                  {t.bookings.proposalNote(requestTypes[proposal.kind].label, proposal.to === state.viewer)}
                </p>
              )}
              {!proposal && booking.status === 'pending' && (
                <p className="record-note">{t.bookings.pendingOverlapNote}</p>
              )}
              {booking.reason && <p className="record-note">{booking.reason}</p>}

              <div className="booking-card-actions">
                {proposal?.to === state.viewer ? (
                  <Button variant="primary" className="btn--block" onClick={() => onProposal(proposal)}>
                    {t.bookings.reviewProposal}
                  </Button>
                ) : booking.status === 'pending' && booking.owner === state.viewer ? (
                  <BookingReplyButtons booking={booking} action={action} onClose={() => {}} />
                ) : (
                  <Button className="btn--block" onClick={() => onOpen(booking)}>
                    <span>{t.bookings.viewDetails}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                )}
              </div>
            </article>
          )
        })}

        {!bookings.length && (
          <Card>
            <Empty title={t.bookings.emptyTitle}>{t.bookings.emptyDesc}</Empty>
          </Card>
        )}
      </div>
    </div>
  )
}
