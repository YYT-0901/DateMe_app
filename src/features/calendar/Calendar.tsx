import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Globe2,
  List,
  LockKeyhole,
  MapPin,
  Plus,
} from 'lucide-react'
import { useEffect, useRef, useState, type TouchEvent } from 'react'
import type { Activity, BookingSummary, Snapshot } from '../../api/types'
import {
  Avatar,
  Badge,
  Button,
  Card,
  Notice,
  SegmentedControl,
} from '../../components/ui'
import { useI18n } from '../../lib/i18n'
import { availableFor, displayName, friendsOf } from '../../lib/snapshot'
import {
  addDays,
  addMonths,
  dayLabel,
  localInstant,
  miniWeekdaysFor,
  monthFor,
  monthYearLabel,
  pad,
  rangeLabel,
  weekdayIndex,
  weekdaysFor,
  weekFor,
  zoneLabel,
  zonedParts,
} from '../../lib/time'
import { hapticSelection } from '../../native/platform'

type CalendarProps = {
  state: Snapshot
  zone: string
  now: number
  target: string
  busy: boolean
  onMonth: (month: string) => void
  onTarget: (id: string) => void
  onActivity: (activity: Activity) => void
  onSlot: (day?: string, time?: string) => void
  onAvailability: () => void
  onBooking: (booking: BookingSummary) => void
}

function eventsFor(activities: Activity[], day: string, zone: string) {
  return activities
    .flatMap((activity) => {
      const start = zonedParts(activity.start, zone)
      const end = zonedParts(activity.end, zone)
      if (start.day > day || end.day < day || (end.day === day && end.hour === 0)) return []
      return [
        {
          activity,
          top: start.day === day ? start.hour : 0,
          bottom: end.day === day ? end.hour : 24,
        },
      ]
    })
    .sort((a, b) => a.top - b.top)
}

function availabilityForDay(
  availability: Snapshot['availability'],
  owner: string,
  day: string,
  zone: string,
) {
  return availability
    .filter((window) => window.owner === owner)
    .flatMap((window) => {
      const start = zonedParts(window.start, zone)
      const end = zonedParts(window.end, zone)
      if (start.day > day || end.day < day || (end.day === day && end.hour === 0)) return []
      const from = start.day === day ? start.time : '00:00'
      const to = end.day === day ? end.time : '24:00'
      return [`${from}–${to}`]
    })
}

function EventStatus({ activity }: { activity: Activity }) {
  const { t } = useI18n()
  return activity.readable ? (
    <Badge tone={activity.bookingId ? 'blue' : 'green'}>
      {activity.bookingId ? t.calendar.statusConfirmed : t.calendar.statusPersonal}
    </Badge>
  ) : (
    <Badge>
      <LockKeyhole size={11} aria-hidden="true" />
      {t.calendar.statusBusy}
    </Badge>
  )
}

export function Calendar({
  state,
  zone,
  now,
  target,
  busy,
  onMonth,
  onTarget,
  onActivity,
  onSlot,
  onAvailability,
  onBooking,
}: CalendarProps) {
  const { locale, t } = useI18n()
  const [mode, setMode] = useState<'day' | 'agenda'>('day')
  const [showPast, setShowPast] = useState(false)
  const self = target === state.viewer
  const today = zonedParts(now, zone).day
  const month = state.month
  const [yearNum, monthNum] = month.split('-').map(Number)
  const defaultDay = monthFor(today) === month ? today : `${month}-01`
  const [selectedDay, setSelectedDay] = useState(() => defaultDay)
  const swipeStartX = useRef<number | null>(null)
  const weekdays = weekdaysFor(locale)
  const miniWeekdays = miniWeekdaysFor(locale)
  const activities = state.calendars[target] ?? []
  const friends = friendsOf(state)
  const upcoming = state.nextBooking
  const me = state.people.find((person) => person.id === state.viewer)

  useEffect(() => {
    if (monthFor(selectedDay) !== month) {
      setSelectedDay(monthFor(today) === month ? today : `${month}-01`)
    }
  }, [month, today])

  const activeDay = monthFor(selectedDay) === month ? selectedDay : defaultDay
  const activeDayIndex = weekdayIndex(activeDay)
  const activeWeek = weekFor(activeDay)
  const agendaDays = Array.from({ length: 7 }, (_, index) => addDays(activeWeek, index)).filter(
    (day) => monthFor(day) === month,
  )
  const dayEvents = eventsFor(activities, activeDay, zone)
  const dayOpenWindows = availabilityForDay(state.availability, target, activeDay, zone)

  const offset = weekdayIndex(`${month}-01`)
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate()

  const quickSlots: string[] = []
  if (activeDay >= today) {
    for (let hour = 8; hour <= 22; hour++) {
      const time = `${pad(hour)}:00`
      try {
        const start = localInstant(activeDay, time, zone, locale)
        const end = start + 3_600_000
        const free = !activities.some(
          (item) => Date.parse(item.start) < end && start < Date.parse(item.end),
        )
        if (start > now && free && (self || availableFor(state, target, start, end))) {
          quickSlots.push(time)
        }
      } catch {
        /* Skip DST gap or ambiguous local hour. */
      }
    }
  }

  function stepMonth(delta: number) {
    if (busy) return
    hapticSelection()
    onMonth(addMonths(month, delta))
  }

  function handleMonthTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length === 1) swipeStartX.current = event.touches[0].clientX
  }

  function handleMonthTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (swipeStartX.current === null || busy) return
    const deltaX = event.changedTouches[0].clientX - swipeStartX.current
    swipeStartX.current = null
    if (Math.abs(deltaX) < 48) return
    stepMonth(deltaX < 0 ? 1 : -1)
  }

  function jumpToDay(day: string, forceDayMode = false) {
    const targetWeek = weekFor(day)
    const sameWeek = targetWeek === activeWeek
    setSelectedDay(day)
    if (forceDayMode || (mode !== 'day' && sameWeek)) {
      setMode('day')
    }
    const targetMonth = monthFor(day)
    if (targetMonth !== month) onMonth(targetMonth)
  }

  const hidePast = agendaDays.includes(today) && agendaDays.some((day) => day < today)
  const visibleAgendaDays =
    hidePast && !showPast ? agendaDays.filter((day) => day >= today) : agendaDays

  return (
    <div className="calendar-page">
      {/* Horizontal Friend / Member Switcher Strip */}
      <div className="member-strip" role="region" aria-label={t.calendar.membersTitle}>
        {[me, ...friends].map(
          (member) =>
            member && (
              <button
                key={member.id}
                type="button"
                className={`member-chip${target === member.id ? ' is-active' : ''}`}
                aria-pressed={target === member.id}
                onClick={() => {
                  if (target !== member.id) hapticSelection()
                  onTarget(member.id)
                }}
              >
                <Avatar name={displayName(member, locale)} size="sm" />
                <span>{member.id === state.viewer ? t.calendar.meShort : displayName(member, locale)}</span>
              </button>
            ),
        )}
      </div>

      {/* Upcoming Meetup Highlight Banner */}
      {self && upcoming && (
        <button
          type="button"
          className="next-meetup-banner"
          onClick={() => {
            hapticSelection()
            onBooking(upcoming)
          }}
        >
          <div className="next-meetup-badge">
            <Clock3 size={15} aria-hidden="true" />
            <span>{t.calendar.nextMeetupTitle}</span>
          </div>
          <div className="next-meetup-body">
            <strong>{upcoming.title}</strong>
            <span className="mono">{rangeLabel(upcoming, zone, true, locale)}</span>
          </div>
          <ChevronRight size={18} className="next-meetup-arrow" aria-hidden="true" />
        </button>
      )}

      {/* Calendar Controls & Full-Month Calendar */}
      <Card className="cal-strip-card">
        <div className="cal-strip-top">
          <div className="cal-month-nav">
            <button
              type="button"
              className="month-nav-arrow"
              aria-label={t.calendar.prevMonth}
              disabled={busy}
              onClick={() => stepMonth(-1)}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <span className="month-heading">
              <CalendarDays size={15} aria-hidden="true" />
              <strong>{monthYearLabel(yearNum, monthNum, locale)}</strong>
            </span>
            <button
              type="button"
              className="month-nav-arrow"
              aria-label={t.calendar.nextMonth}
              disabled={busy}
              onClick={() => stepMonth(1)}
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>

          <div className="cal-strip-actions">
            {self ? (
              <Button variant="quiet" className="mini-action-btn" onClick={onAvailability}>
                <Clock3 size={15} aria-hidden="true" />
                <span>{t.calendar.availabilityBtn}</span>
              </Button>
            ) : (
              <Button
                variant="quiet"
                className="mini-action-btn"
                onClick={() => onTarget(state.viewer)}
              >
                <span>{t.calendar.backToMySchedule}</span>
              </Button>
            )}
            <Button
              variant="quiet"
              className="mini-action-btn"
              disabled={busy}
              onClick={() => {
                hapticSelection()
                jumpToDay(today, true)
              }}
            >
              {t.calendar.today}
            </Button>
          </div>
        </div>

        {/* Full-Month Calendar Grid with Swipe */}
        <div
          className="cal-month-grid"
          onTouchStart={handleMonthTouchStart}
          onTouchEnd={handleMonthTouchEnd}
        >
          {miniWeekdays.map((label, idx) => (
            <span className="cal-month-weekday" key={idx}>
              {label}
            </span>
          ))}
          {Array.from({ length: offset }, (_, idx) => (
            <span className="cal-month-blank" key={`blank-${idx}`} aria-hidden="true" />
          ))}
          {Array.from({ length: daysInMonth }, (_, idx) => {
            const day = `${month}-${pad(idx + 1)}`
            const items = eventsFor(activities, day, zone)
            const hasPersonal = items.some((e) => e.activity.readable && !e.activity.bookingId)
            const hasBooking = items.some((e) => e.activity.readable && Boolean(e.activity.bookingId))
            const hasBusy = items.some((e) => !e.activity.readable)
            const isToday = day === today
            const isSelected = day === activeDay
            const hasDots = hasPersonal || hasBooking || hasBusy
            return (
              <button
                key={day}
                type="button"
                className={`cal-month-day${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                disabled={busy}
                aria-label={t.calendar.miniWeekAria(day)}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                onClick={() => {
                  hapticSelection()
                  jumpToDay(day)
                }}
              >
                <span className="cal-month-num mono">{idx + 1}</span>
                {hasDots && (
                  <span className="cal-month-dots" aria-hidden="true">
                    {hasPersonal && <i className="dot dot--green" />}
                    {hasBooking && <i className="dot dot--blue" />}
                    {hasBusy && <i className="dot dot--slate" />}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="cal-strip-bottom">
          <span className="zone-chip">
            <Globe2 size={13} aria-hidden="true" />
            {zoneLabel(zone, locale)}
          </span>
          <SegmentedControl
            compact
            label={t.calendar.viewGroupLabel}
            value={mode}
            onChange={setMode}
            options={[
              [
                'day',
                <>
                  <CalendarDays size={13} aria-hidden="true" />
                  {t.calendar.dayView}
                </>,
              ],
              [
                'agenda',
                <>
                  <List size={13} aria-hidden="true" />
                  {t.calendar.agendaView}
                </>,
              ],
            ]}
          />
        </div>
      </Card>

      {!self && (
        <Notice>
          <LockKeyhole size={15} aria-hidden="true" />
          <span>{t.calendar.friendNotice}</span>
        </Notice>
      )}

      {mode === 'day' ? (
        <section className="day-timeline">
          <div className="day-timeline-head">
            <div>
              <h2>
                {t.calendar.weekdayHeader(weekdays[activeDayIndex])} · {dayLabel(activeDay, locale)}
                {activeDay === today && <Badge tone="amber">{t.calendar.todayBadge}</Badge>}
              </h2>
              <p className="day-availability-line">
                <Clock3 size={13} aria-hidden="true" />
                {dayOpenWindows.length > 0 ? (
                  <span>
                    {t.calendar.openWindowsLabel}: {dayOpenWindows.join(', ')}
                  </span>
                ) : (
                  <span>{t.calendar.closedForDay}</span>
                )}
              </p>
            </div>
            {activeDay >= today && (
              <Button
                variant="secondary"
                className="compact-btn"
                onClick={() => onSlot(activeDay)}
                aria-label={t.calendar.chooseTimeAria(activeDay)}
              >
                <Plus size={15} aria-hidden="true" />
                <span>{t.calendar.chooseTime}</span>
              </Button>
            )}
          </div>

          {dayEvents.length > 0 ? (
            <div className="event-stack">
              {dayEvents.map(({ activity }) => {
                const variant = !activity.readable
                  ? 'busy'
                  : activity.bookingId
                    ? 'booking'
                    : 'personal'
                return (
                  <button
                    key={activity.id}
                    type="button"
                    className={`event-card event-card--${variant}`}
                    onClick={() => {
                      hapticSelection()
                      onActivity(activity)
                    }}
                  >
                    <div className="event-card-top">
                      <span className="event-time mono">
                        {rangeLabel(activity, zone, false, locale)}
                      </span>
                      <EventStatus activity={activity} />
                    </div>
                    <strong className="event-title">
                      {!activity.readable && <LockKeyhole size={14} aria-hidden="true" />}
                      {activity.title}
                    </strong>
                    {activity.readable && activity.place && (
                      <span className="event-meta">
                        <MapPin size={13} aria-hidden="true" />
                        {activity.place}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <Card className="day-empty-card">
              <strong>{t.calendar.noActivities}</strong>
              <p className="muted">
                {self ? t.calendar.noActivitiesHint : t.calendar.noActivitiesFriendHint}
              </p>
            </Card>
          )}

          {quickSlots.length > 0 && (
            <div className="quick-slots">
              <div className="quick-slots-label">
                <span>{t.calendar.quickSlotsTitle}</span>
                <small>{self ? t.calendar.newActivity : t.calendar.bookFriend}</small>
              </div>
              <div className="quick-slots-grid">
                {quickSlots.map((time) => (
                  <button
                    key={time}
                    type="button"
                    className="slot-chip mono"
                    aria-label={t.calendar.slotAria(activeDay, time, self)}
                    onClick={() => {
                      hapticSelection()
                      onSlot(activeDay, time)
                    }}
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>{time}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="agenda-stack">
          {hidePast && (
            <div className="agenda-past-toggle">
              <Button variant="quiet" onClick={() => setShowPast((v) => !v)}>
                {showPast ? t.calendar.hidePast : t.calendar.showPast}
              </Button>
            </div>
          )}
          {visibleAgendaDays.map((day) => {
            const events = eventsFor(activities, day, zone)
            return (
              <Card className="agenda-day-card" key={day}>
                <div className="agenda-day-head">
                  <h3>
                    {t.calendar.weekdayHeader(weekdays[weekdayIndex(day)])} · {dayLabel(day, locale)}
                    {day === today && <Badge tone="amber">{t.calendar.todayBadge}</Badge>}
                  </h3>
                  {day >= today && (
                    <Button
                      variant="quiet"
                      className="mini-action-btn"
                      onClick={() => onSlot(day)}
                      aria-label={t.calendar.chooseTimeAria(day)}
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>{t.calendar.chooseTime}</span>
                    </Button>
                  )}
                </div>
                {events.length > 0 ? (
                  <div className="agenda-items">
                    {events.map(({ activity }) => (
                      <button
                        key={activity.id}
                        type="button"
                        className="agenda-row"
                        onClick={() => {
                          hapticSelection()
                          onActivity(activity)
                        }}
                      >
                        <span className="mono">{rangeLabel(activity, zone, false, locale)}</span>
                        <strong>{activity.title}</strong>
                        <EventStatus activity={activity} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="muted agenda-empty-text">{t.calendar.noActivities}</p>
                )}
              </Card>
            )
          })}
        </section>
      )}

      <div className="calendar-legend">
        <span className="legend-item">
          <i className="dot dot--green" />
          {t.calendar.legendPersonal}
        </span>
        <span className="legend-item">
          <i className="dot dot--blue" />
          {t.calendar.legendConfirmed}
        </span>
        <span className="legend-item">
          <i className="dot dot--slate" />
          {t.calendar.legendBusy}
        </span>
      </div>
    </div>
  )
}
