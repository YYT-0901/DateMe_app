import { Bell, CheckCheck, Mail } from 'lucide-react'
import type { Notice as Message, Snapshot } from '../../api/types'
import type { Action } from '../../app/useWorkspace'
import { Badge, Button, Card, Empty, Notice } from '../../components/ui'
import { useOperation } from '../../components/useOperation'
import { useI18n } from '../../lib/i18n'
import { timestamp } from '../../lib/time'

function MessageRow({
  item,
  action,
  zone,
  onBooking,
}: {
  item: Message
  action: Action
  zone: string
  onBooking: (id: string) => void
}) {
  const { locale, t } = useI18n()
  const operation = useOperation()
  return (
    <article className={`card message-card${item.read ? '' : ' message-card--unread'}`}>
      <div className="message-card-head">
        <span className={`message-icon${item.email === 'failed' ? ' message-icon--error' : ''}`}>
          {item.email === 'failed' ? (
            <Mail size={18} aria-hidden="true" />
          ) : (
            <Bell size={18} aria-hidden="true" />
          )}
        </span>
        <div className="message-title-wrap">
          <div className="message-title-line">
            <h3>{item.title}</h3>
            {!item.read && <Badge tone="amber">{t.notifications.unreadBadge}</Badge>}
          </div>
          <time className="message-time" dateTime={item.at}>
            {timestamp(item.at, zone, locale)}
          </time>
        </div>
      </div>

      <p className="message-body">{item.body}</p>

      <div className="message-footer">
        <Badge tone={item.email === 'failed' ? 'red' : item.email === 'sent' ? 'green' : 'neutral'}>
          {t.notifications.delivery[item.email] || t.notifications.delivery.pending}
        </Badge>
        <div className="message-actions">
          {item.email === 'failed' && (
            <Button
              variant="quiet"
              className="mini-action-btn"
              disabled={operation.busy}
              onClick={() =>
                void operation.run(() =>
                  action('/api/notifications/retry', { id: item.id }, t.notifications.retryMailToast),
                )
              }
            >
              {t.notifications.retryMail}
            </Button>
          )}
          {item.booking && (
            <Button
              variant="secondary"
              className="mini-action-btn"
              disabled={operation.busy}
              onClick={() =>
                void operation.run(async () => {
                  if (!item.read) await action('/api/notifications/read', { id: item.id })
                  onBooking(item.booking)
                })
              }
            >
              {t.notifications.viewBooking}
            </Button>
          )}
        </div>
      </div>
      {operation.error && <Notice error>{operation.error}</Notice>}
    </article>
  )
}

export function Notifications({
  state,
  zone,
  action,
  onBooking,
}: {
  state: Snapshot
  zone: string
  action: Action
  onBooking: (id: string) => void
}) {
  const { t } = useI18n()
  const operation = useOperation()
  const unread = state.notifications.filter((item) => !item.read).length

  return (
    <div className="page-stack">
      <div className="messages-bar">
        <span className="messages-unread-pill">{t.notifications.unreadCount(unread)}</span>
        <Button
          variant="quiet"
          className="mini-action-btn"
          disabled={!unread || operation.busy}
          onClick={() =>
            void operation.run(() =>
              action('/api/notifications/read', { all: true }, t.notifications.markAllReadToast),
            )
          }
        >
          <CheckCheck size={16} aria-hidden="true" />
          <span>{t.notifications.markAllRead}</span>
        </Button>
      </div>

      {operation.error && <Notice error>{operation.error}</Notice>}

      <div className="record-list">
        {state.notifications.map((item) => (
          <MessageRow key={item.id} {...{ item, action, zone, onBooking }} />
        ))}
        {!state.notifications.length && (
          <Card>
            <Empty title={t.notifications.emptyTitle}>{t.notifications.emptyDesc}</Empty>
          </Card>
        )}
      </div>
    </div>
  )
}
