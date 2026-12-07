import { Check, Send, Sparkles, Square, SquarePen } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { ApiError, request } from '../../api/client'
import { streamAssistant, type AssistantAction } from '../../api/assistant'
import { BottomSheet, Button, Notice } from '../../components/ui'
import { errorMessage } from '../../lib/copy'
import { useI18n } from '../../lib/i18n'
import { hapticNotification, hapticSelection } from '../../native/platform'
import { AssistantMarkdown } from './AssistantMarkdown'

type ChatEntry = {
  role: 'user' | 'assistant'
  content: string
  action?: AssistantAction
  status?: 'pending' | 'done' | 'cancelled'
  streaming?: boolean
  incomplete?: boolean
}

export function SpriteFace({ small = false }: { small?: boolean }): ReactElement {
  return (
    <span className={`sprite-character${small ? ' sprite-character--sm' : ''}`} aria-hidden="true">
      <span className="sprite-antenna">✦</span>
      <span className="sprite-eyes">
        <i />
        <i />
      </span>
      <span className="sprite-cheeks">
        <i />
        <i />
      </span>
      <span className="sprite-smile" />
    </span>
  )
}

function ActionSummary({ action }: { action: AssistantAction }): ReactElement {
  const { locale, t } = useI18n()
  const c = action.command
  const schedule = action.operation === 'activities' || action.operation === 'bookings'
  let heading = t.assistant.headingDayAvailability
  if (action.operation === 'activities') heading = t.assistant.headingActivity
  if (action.operation === 'bookings') heading = t.assistant.headingBooking
  if (action.operation === 'availability/default') heading = t.assistant.headingDefaultAvailability
  const hours = c.defaultAvailability
  const dateFormat = new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: action.timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
  })
  let hoursText = `${c.start}–${c.end}`
  if (hours) {
    hoursText = `${hours.start}–${hours.end}${hours.enabled ? '' : t.assistant.pausedSuffix}`
  } else if (c.mode === 'closed') {
    hoursText = t.assistant.closedDay
  }
  return (
    <>
      <strong>{heading}</strong>
      {schedule ? (
        <dl className="facts sprite-facts">
          <div className="fact-row">
            <dt>{t.assistant.fieldTitle}</dt>
            <dd>{c.title}</dd>
          </div>
          <div className="fact-row">
            <dt>{t.assistant.fieldTime}</dt>
            <dd>
              {dateFormat.format(new Date(c.start))} – {dateFormat.format(new Date(c.end))}
            </dd>
          </div>
          {action.friend && (
            <div className="fact-row">
              <dt>{t.assistant.fieldFriend}</dt>
              <dd>{action.friend}</dd>
            </div>
          )}
          {c.place && (
            <div className="fact-row">
              <dt>{t.assistant.fieldPlace}</dt>
              <dd>{c.place}</dd>
            </div>
          )}
          {c.notes && (
            <div className="fact-row">
              <dt>{t.assistant.fieldNotes}</dt>
              <dd>{c.notes}</dd>
            </div>
          )}
          <div className="fact-row">
            <dt>{t.assistant.fieldVisibility}</dt>
            <dd>{t.assistant.visibilityValue}</dd>
          </div>
        </dl>
      ) : (
        <p className="mono">
          {c.day || t.assistant.everyDay} · {hoursText}
        </p>
      )}
      <small className="muted">{t.assistant.timezone(action.timezone)}</small>
      {action.operation === 'bookings' && (
        <small className="muted">{t.assistant.bookingPendingHint}</small>
      )}
    </>
  )
}

function conversation(
  entries: ChatEntry[],
  input: string,
  interruptedPrefix: string,
): { role: string; content: string }[] {
  const recent = entries.slice(-14).map(({ role, content, incomplete }) => {
    if (!incomplete) return { role, content }
    const context = `${interruptedPrefix}\n${content}`
    return { role, content: Array.from(context).slice(0, 4000).join('') }
  })
  while (
    recent.reduce((sum, item) => sum + new TextEncoder().encode(item.content).length, 0) > 16000
  ) {
    recent.splice(0, 2)
  }
  return [...recent, { role: 'user', content: input }]
}

export function CalendarSprite({
  csrf,
  open,
  onOpenChange,
  onSessionExpired,
  onSaved,
  onCalendar,
}: {
  csrf: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSessionExpired: () => void
  onSaved: () => Promise<unknown>
  onCalendar: (start?: string) => void
}): ReactElement | null {
  const { t } = useI18n()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [enabled, setEnabled] = useState<boolean>()
  const guard = useRef(false)
  const tail = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  useEffect(() => {
    if (!open) {
      controller.current?.abort()
      return
    }
    follow.current = true
    let active = true
    void request<{ enabled: boolean }>('/api/assistant')
      .then((result) => {
        if (active) setEnabled(result.enabled)
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(errorMessage(failure))
          if (failure instanceof ApiError && failure.status === 401) onSessionExpired()
        }
      })
    return () => {
      active = false
    }
  }, [open, onSessionExpired])

  useEffect(() => {
    const end = tail.current
    if (!open || !end) return
    const scroll = () => {
      if (follow.current) end.scrollIntoView({ block: 'nearest' })
    }
    scroll()
    const observer = new ResizeObserver(scroll)
    const lastMessage = end.parentElement?.querySelector('article:last-of-type')
    if (lastMessage) observer.observe(lastMessage)
    return () => observer.disconnect()
  }, [entries, busy, open])

  function handleFailure(failure: unknown): void {
    setError(errorMessage(failure))
    if (failure instanceof ApiError && failure.status === 401) onSessionExpired()
  }

  async function send(text: string): Promise<void> {
    const content = text.trim()
    if (!content || content.length > 2000 || guard.current || enabled === false) return
    guard.current = true
    follow.current = true
    setBusy(true)
    setError('')
    const previous = entries.map((entry): ChatEntry =>
      entry.status === 'pending' ? { ...entry, status: 'cancelled' } : entry,
    )
    setInput('')
    const active = new AbortController()
    controller.current = active
    let received = ''
    setEntries([
      ...previous,
      { role: 'user', content },
      { role: 'assistant', content: '', streaming: true },
    ])
    try {
      const result = await streamAssistant({
        messages: conversation(previous, content, t.assistant.interruptedPrefix),
        csrf,
        signal: active.signal,
        onText: (chunk) => {
          received = chunk
          setEntries([
            ...previous,
            { role: 'user', content },
            { role: 'assistant', content: chunk, streaming: true },
          ])
        },
      })
      setEntries([
        ...previous,
        { role: 'user', content },
        {
          role: 'assistant',
          content: result.message,
          action: result.action,
          status: result.action ? 'pending' : undefined,
        },
      ])
    } catch (failure) {
      setEntries([
        ...previous,
        { role: 'user', content },
        { role: 'assistant', content: received, incomplete: true },
      ])
      if (!active.signal.aborted) {
        handleFailure(
          failure instanceof ApiError ? failure : new ApiError('assistant_stream_interrupted', 502),
        )
      }
    } finally {
      controller.current = null
      guard.current = false
      setBusy(false)
    }
  }

  async function confirm(index: number, action: AssistantAction): Promise<void> {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      await request('/api/assistant/confirm', { token: action.token }, csrf)
      hapticNotification('success')
      const content =
        action.operation === 'bookings' ? t.assistant.confirmBookingDone : t.assistant.confirmOtherDone
      setEntries((items) =>
        items.map((item, i) => (i === index ? { ...item, content, status: 'done' } : item)),
      )
      await onSaved()
    } catch (failure) {
      hapticNotification('error')
      handleFailure(failure)
    } finally {
      guard.current = false
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void send(input)
  }

  if (!open) return null

  return (
    <BottomSheet
      title={t.assistant.name}
      fullHeight
      onClose={() => onOpenChange(false)}
      headerActions={
        <Button
          className="icon-btn"
          variant="quiet"
          aria-label={t.assistant.newChatAria}
          title={t.assistant.newChatAria}
          disabled={busy || !entries.length}
          onClick={() => {
            hapticSelection()
            setEntries([])
            setError('')
            setInput('')
          }}
        >
          <SquarePen size={19} aria-hidden="true" />
        </Button>
      }
    >
      <div className="sprite-chat">
        <div
          className="sprite-messages"
          role="log"
          aria-label={t.assistant.chatLogAria}
          aria-live="polite"
          aria-relevant="additions text"
          onScroll={(event) => {
            const list = event.currentTarget
            follow.current = list.scrollHeight - list.scrollTop - list.clientHeight < 64
          }}
        >
          {!entries.length && (
            <div className="sprite-welcome">
              <SpriteFace />
              <div>
                <strong>{t.assistant.welcomeTitle}</strong>
                <p>{t.assistant.welcomeBody}</p>
              </div>
            </div>
          )}

          <p className="sprite-privacy">{t.assistant.privacyNotice}</p>

          {enabled === false && (
            <Notice error>{errorMessage(new ApiError('assistant_not_configured', 503))}</Notice>
          )}

          {!entries.length && (
            <div className="sprite-suggestions">
              {t.assistant.suggestions.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="suggestion-chip"
                  disabled={busy || enabled !== true}
                  onClick={() => {
                    hapticSelection()
                    void send(text)
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          )}

          {entries.map((entry, index) => (
            <article key={index} className={`sprite-bubble sprite-bubble--${entry.role}`}>
              <small className="sprite-sender">
                {entry.role === 'user' ? t.assistant.you : t.assistant.name}
              </small>
              {entry.role === 'assistant' ? (
                <AssistantMarkdown content={entry.content} streaming={entry.streaming} />
              ) : (
                <p>{entry.content}</p>
              )}
              {entry.incomplete && <small className="muted">{t.assistant.incompleteNotice}</small>}
              {entry.action && (
                <div className="sprite-action-card">
                  <ActionSummary action={entry.action} />
                  {entry.status === 'pending' && (
                    <>
                      <small className="muted">{t.assistant.cardExpiryNote}</small>
                      <div className="sheet-actions">
                        <Button
                          disabled={busy}
                          onClick={() =>
                            setEntries((items) =>
                              items.map((item, i) =>
                                i === index ? { ...item, status: 'cancelled' } : item,
                              ),
                            )
                          }
                        >
                          {t.app.cancel}
                        </Button>
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() => {
                            if (entry.action) void confirm(index, entry.action)
                          }}
                        >
                          {t.assistant.confirmBtn}
                        </Button>
                      </div>
                    </>
                  )}
                  {entry.status === 'done' && (
                    <div className="sprite-done-row">
                      <span className="sprite-done">
                        <Check size={15} /> {t.assistant.executedBadge}
                      </span>
                      <Button
                        variant="secondary"
                        className="compact-btn"
                        onClick={() => {
                          onOpenChange(false)
                          onCalendar(entry.action?.command.start)
                        }}
                      >
                        {t.assistant.viewCalendarBtn}
                      </Button>
                    </div>
                  )}
                  {entry.status === 'cancelled' && (
                    <small className="muted">{t.assistant.cancelledNote}</small>
                  )}
                </div>
              )}
            </article>
          ))}

          {busy && (
            <p className="sprite-thinking" role="status">
              <Sparkles size={15} /> {t.assistant.thinking}
            </p>
          )}
          <div ref={tail} />
        </div>

        {error && <Notice error>{error}</Notice>}

        <form className="sprite-composer" onSubmit={submit} aria-busy={busy}>
          <textarea
            rows={1}
            aria-label={t.assistant.composerLabel}
            value={input}
            maxLength={2000}
            disabled={busy || enabled !== true}
            placeholder={t.assistant.composerPlaceholder}
            title={t.assistant.composerTitle}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
              if (event.key !== 'Enter' || event.shiftKey) return
              event.preventDefault()
              if (!event.repeat) void send(input)
            }}
          />
          {busy && controller.current ? (
            <Button
              className="sprite-send-btn"
              aria-label={t.assistant.stopBtn}
              onClick={() => controller.current?.abort()}
            >
              <Square size={16} />
            </Button>
          ) : (
            <Button
              variant="primary"
              className="sprite-send-btn"
              type="submit"
              aria-label={t.assistant.sendBtn}
              disabled={busy || !input.trim() || enabled !== true}
            >
              <Send size={17} />
            </Button>
          )}
        </form>
      </div>
    </BottomSheet>
  )
}
