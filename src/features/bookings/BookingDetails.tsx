import { ArrowRight, History, LockKeyhole } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Activity, Booking, BookingSummary, Proposal, Snapshot } from '../../api/types'
import type { Action } from '../../app/useWorkspace'
import { Badge, BottomSheet, Button, Notice, Status } from '../../components/ui'
import { useOperation } from '../../components/useOperation'
import { useI18n } from '../../lib/i18n'
import { displayName, nameOf, otherPerson, pendingProposal, person } from '../../lib/snapshot'
import { rangeLabel } from '../../lib/time'

type Actions = { action: Action; onClose: () => void }
type DetailProps = { state: Snapshot; zone: string; onClose: () => void }

function DetailFacts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="facts">
      {rows.map(([label, content]) => (
        <div key={label} className="fact-row">
          <dt>{label}</dt>
          <dd>{content}</dd>
        </div>
      ))}
    </dl>
  )
}

export function BookingReplyButtons({
  booking,
  action,
  onClose,
}: Actions & { booking: Pick<BookingSummary, 'id'> }) {
  const { t } = useI18n()
  const operation = useOperation()
  const reply = (accept: boolean) =>
    void operation.run(async () => {
      await action(
        '/api/bookings/reply',
        { id: booking.id, accept },
        accept ? t.bookings.replyAcceptToast : t.bookings.replyDeclineToast,
      )
      onClose()
    })
  return (
    <div className="reply-wrap">
      <div className="sheet-actions">
        <Button disabled={operation.busy} onClick={() => reply(false)}>
          {t.bookings.replyDecline}
        </Button>
        <Button disabled={operation.busy} variant="primary" onClick={() => reply(true)}>
          {t.bookings.replyAccept}
        </Button>
      </div>
      {operation.error && <Notice error>{operation.error}</Notice>}
    </div>
  )
}

export function ActivityDetails({
  activity,
  state,
  zone,
  now,
  onClose,
  onVisibility,
  onChooseTime,
  onEdit,
  onDelete,
}: DetailProps & {
  activity: Activity
  now: number
  onVisibility: () => void
  onChooseTime: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { locale, t } = useI18n()
  const own = activity.owner === state.viewer
  const canModify = own && activity.readable && !activity.bookingId && Date.parse(activity.start) > now
  const requester = activity.readable && activity.bookingId ? person(state, activity.requester) : undefined
  const requesterName =
    activity.readable && activity.bookingId
      ? requester
        ? displayName(requester, locale)
        : activity.requesterName
      : undefined
  return (
    <BottomSheet
      title={activity.title}
      description={rangeLabel(activity, zone, true, locale)}
      onClose={onClose}
    >
      <div className="sheet-stack">
        {!activity.readable ? (
          <>
            <div className="badge-row">
              <Badge>
                <LockKeyhole size={12} aria-hidden="true" />
                {activity.publishName ? t.bookings.busyOnlyName : t.bookings.busyProtected}
              </Badge>
            </div>
            <Notice>{t.bookings.busyNotice}</Notice>
            <div className="sheet-actions">
              <Button variant="primary" className="btn--block" onClick={onChooseTime}>
                {t.bookings.chooseAnotherTime}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="badge-row">
              <Badge tone={activity.bookingId ? 'blue' : 'green'}>
                {activity.bookingId ? t.bookings.typeBooking : t.bookings.typePersonal}
              </Badge>
            </div>
            <DetailFacts
              rows={[
                [t.bookings.factOwner, nameOf(state, activity.owner, locale)],
                ...(requesterName ? ([[t.bookings.factRequester, requesterName]] as const) : []),
                [t.bookings.factPlace, activity.place || t.bookings.factNone],
                [t.bookings.factNotes, activity.notes || t.bookings.factNone],
                [t.bookings.factTimezone, zone],
              ]}
            />
            <Notice>
              <LockKeyhole size={15} aria-hidden="true" />
              <span>{own ? t.bookings.ownVisibilityNotice : t.bookings.grantedVisibilityNotice}</span>
            </Notice>
            <div className="sheet-actions sheet-actions--wrap">
              {own ? (
                <>
                  <Button onClick={onVisibility}>{t.bookings.setVisibility}</Button>
                  {canModify && (
                    <>
                      <Button variant="primary" onClick={onEdit}>
                        {t.bookings.edit}
                      </Button>
                      <Button variant="danger" onClick={onDelete}>
                        {t.bookings.deleteBtn}
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <Button className="btn--block" onClick={onClose}>
                  {t.bookings.gotIt}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}

function ProposalSummary({
  booking,
  proposal,
  zone,
}: {
  booking: Booking
  proposal: Proposal
  zone: string
}) {
  const { locale, t } = useI18n()
  return (
    <div className="proposal-summary">
      <div className="proposal-box">
        <small>{t.bookings.currentVersion(booking.revision)}</small>
        <strong className="mono">{rangeLabel(booking, zone, true, locale)}</strong>
      </div>
      {proposal.kind === 'change' && (
        <>
          <ArrowRight size={16} className="proposal-arrow" aria-hidden="true" />
          <div className="proposal-box proposal-box--next">
            <small>{t.bookings.proposedTime}</small>
            <strong className="mono">{rangeLabel(proposal, zone, true, locale)}</strong>
          </div>
        </>
      )}
    </div>
  )
}

export function BookingDetails({
  booking,
  state,
  zone,
  now,
  action,
  onClose,
  onVisibility,
  onProposal,
  onNewProposal,
}: DetailProps &
  Actions & {
    booking: Booking
    now: number
    onVisibility: () => void
    onProposal: (proposal: Proposal) => void
    onNewProposal: (kind: 'change' | 'cancel') => void
  }) {
  const { locale, t } = useI18n()
  const operation = useOperation()
  const own = booking.owner === state.viewer
  const pending = pendingProposal(state, booking.id)
  const confirmed = booking.status === 'confirmed'
  const future = Date.parse(booking.start) > now
  return (
    <BottomSheet
      title={booking.title}
      description={t.bookings.meetingWith(nameOf(state, otherPerson(state, booking), locale))}
      onClose={onClose}
      busy={operation.busy}
    >
      <div className="sheet-stack">
        <div className="detail-hero">
          <div className="badge-row">
            <Status status={booking.status} />
            {booking.revision > 0 && (
              <Badge tone="blue">{t.bookings.officialVersion(booking.revision)}</Badge>
            )}
          </div>
          <strong className="mono">{rangeLabel(booking, zone, true, locale)}</strong>
        </div>

        <DetailFacts
          rows={[
            [t.bookings.factOwner, nameOf(state, booking.owner, locale)],
            [t.bookings.factRequester, nameOf(state, booking.requester, locale)],
            [t.bookings.factTimezone, zone],
            [t.bookings.factPlace, booking.place || t.bookings.locationTbd],
            [t.bookings.factNotes, booking.notes || t.bookings.factNoNotes],
          ]}
        />

        <Notice>
          <LockKeyhole size={15} aria-hidden="true" />
          <span>{t.bookings.participantsAlwaysView}</span>
        </Notice>

        {pending && (
          <>
            <Notice>
              <span>
                {t.bookings.pendingProposalNotice(nameOf(state, pending.from, locale), pending.kind)}
              </span>
            </Notice>
            <ProposalSummary booking={booking} proposal={pending} zone={zone} />
          </>
        )}
        {booking.reason && <Notice>{booking.reason}</Notice>}
        {confirmed && !future && <Notice>{t.bookings.startedCannotModify}</Notice>}

        <h3 className="section-label">
          <History size={16} aria-hidden="true" />
          <span>{t.bookings.versionHistory}</span>
        </h3>
        {booking.versions.length ? (
          <ol className="versions">
            {[...booking.versions].reverse().map((version) => (
              <li key={version.id}>
                <div>
                  <strong>v{version.number}</strong>{' '}
                  <span className="muted">
                    {version.number === booking.revision
                      ? t.bookings.versionCurrent
                      : t.bookings.versionPrevious}
                  </span>
                </div>
                <span className="version-meta">
                  {t.bookings.versionApprovedBy(
                    rangeLabel(version, zone, true, locale),
                    nameOf(state, version.by, locale),
                  )}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">{t.bookings.versionPendingHint}</p>
        )}

        {operation.error && <Notice error>{operation.error}</Notice>}

        <div className="sheet-actions sheet-actions--wrap">
          {booking.status === 'pending' &&
            (own ? (
              <BookingReplyButtons {...{ booking, action, onClose }} />
            ) : (
              <Button
                className="btn--block"
                disabled={operation.busy}
                variant="danger"
                onClick={() =>
                  void operation.run(async () => {
                    await action('/api/bookings/withdraw', { id: booking.id }, t.bookings.withdrawToast)
                    onClose()
                  })
                }
              >
                {t.bookings.withdrawBtn}
              </Button>
            ))}
          {confirmed && own && <Button onClick={onVisibility}>{t.bookings.visibilityBtn}</Button>}
          {confirmed &&
            (pending ? (
              <Button variant="primary" onClick={() => onProposal(pending)}>
                {t.bookings.viewPendingProposal}
              </Button>
            ) : (
              <>
                <Button disabled={!future} onClick={() => onNewProposal('change')}>
                  {t.bookings.requestChange}
                </Button>
                <Button disabled={!future} variant="danger" onClick={() => onNewProposal('cancel')}>
                  {t.bookings.requestCancel}
                </Button>
              </>
            ))}
        </div>
      </div>
    </BottomSheet>
  )
}

export function ProposalDetails({
  booking,
  proposal,
  state,
  zone,
  action,
  onClose,
  onBack,
}: DetailProps &
  Actions & {
    booking: Booking
    proposal: Proposal
    onBack: () => void
  }) {
  const { locale, t } = useI18n()
  const operation = useOperation()
  const change = proposal.kind === 'change'
  const canReply = proposal.to === state.viewer && proposal.status === 'pending'
  const reply = (accept: boolean) =>
    void operation.run(async () => {
      await action(
        '/api/proposals/reply',
        { id: proposal.id, accept },
        accept ? t.bookings.proposalApprovedToast : t.bookings.proposalDeclinedToast,
      )
      onClose()
    })
  return (
    <BottomSheet
      title={change ? t.bookings.proposalTitleChange : t.bookings.proposalTitleCancel}
      description={`${nameOf(state, proposal.from, locale)} · ${booking.title}`}
      onClose={onClose}
      busy={operation.busy}
    >
      <div className="sheet-stack">
        <div className="badge-row">
          <Status status={proposal.status} />
        </div>
        <ProposalSummary {...{ booking, proposal, zone }} />
        <DetailFacts
          rows={[
            [t.bookings.factReason, proposal.reason || t.bookings.factNoReason],
            [t.bookings.factBaseVersion, `v${proposal.base}`],
          ]}
        />
        {proposal.status === 'pending' && <Notice>{t.bookings.proposalPendingNotice}</Notice>}
        {operation.error && <Notice error>{operation.error}</Notice>}
        <div className="sheet-actions sheet-actions--wrap">
          <Button onClick={onBack} disabled={operation.busy}>
            {t.bookings.backToBooking}
          </Button>
          {canReply && (
            <>
              <Button disabled={operation.busy} onClick={() => reply(false)}>
                {t.bookings.declineProposal}
              </Button>
              <Button
                disabled={operation.busy}
                variant={change ? 'primary' : 'danger'}
                onClick={() => reply(true)}
              >
                {change ? t.bookings.approveChange : t.bookings.approveCancel}
              </Button>
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  )
}
