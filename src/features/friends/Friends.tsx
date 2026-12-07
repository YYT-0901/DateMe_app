import { ArrowRight, Globe2, Pencil, Search, UserRoundPlus, X } from 'lucide-react'
import { useState } from 'react'
import type { Invitation, Person, Snapshot } from '../../api/types'
import type { Action } from '../../app/useWorkspace'
import {
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  Empty,
  Field,
  Form,
  Notice,
  SegmentedControl,
  Status,
} from '../../components/ui'
import { useOperation } from '../../components/useOperation'
import { fieldValue } from '../../lib/forms'
import { useI18n } from '../../lib/i18n'
import { displayName, friendsOf, matchesPerson, nameOf, pendingInviteCount } from '../../lib/snapshot'
import { hapticSelection } from '../../native/platform'

export type FriendsView = 'friends' | 'invites'

function InvitationRow({ item, state, action }: { item: Invitation; state: Snapshot; action: Action }) {
  const { locale, t } = useI18n()
  const incoming = item.to === state.viewer
  const name = nameOf(state, incoming ? item.from : item.to, locale)
  const operation = useOperation()
  const reply = (accept: boolean) =>
    void operation.run(() =>
      action(
        '/api/friends/reply',
        { id: item.id, accept },
        accept ? t.friends.acceptToast : t.friends.declineToast,
      ),
    )
  return (
    <article className="card invite-card">
      <div className="invite-top">
        <Avatar name={name} />
        <div className="invite-info">
          <h2>{incoming ? t.friends.wantsToConnect(name) : t.friends.sentInviteTo(name)}</h2>
          <p className="muted">
            {item.status === 'pending'
              ? t.friends.pendingDesc
              : item.status === 'accepted'
                ? t.friends.acceptedDesc
                : t.friends.rejectedDesc}
          </p>
        </div>
        {!(incoming && item.status === 'pending') && <Status status={item.status} />}
      </div>
      {operation.error && <Notice error>{operation.error}</Notice>}
      {incoming && item.status === 'pending' && (
        <div className="sheet-actions">
          <Button disabled={operation.busy} onClick={() => reply(false)}>
            {t.friends.declineInvite}
          </Button>
          <Button disabled={operation.busy} variant="primary" onClick={() => reply(true)}>
            {t.friends.acceptInvite}
          </Button>
        </div>
      )}
    </article>
  )
}

function AliasForm({
  person,
  action,
  onClose,
}: {
  person: Person
  action: Action
  onClose: () => void
}) {
  const { t } = useI18n()
  const [alias, setAlias] = useState(person.alias ?? '')
  const operation = useOperation()

  const saveAlias = (nextValue: string) =>
    void operation.run(async () => {
      const trimmed = nextValue.trim()
      await action(
        '/api/friends/alias',
        { id: person.id, alias: trimmed },
        trimmed ? t.friends.aliasSavedToast : t.friends.aliasClearedToast,
      )
      onClose()
    })

  return (
    <BottomSheet
      title={t.friends.aliasModalTitle}
      description={t.friends.aliasModalDesc}
      onClose={onClose}
      busy={operation.busy}
    >
      <Form
        id="friend-alias-form"
        busy={operation.busy}
        error={operation.error}
        onSubmit={() => saveAlias(alias)}
      >
        <div className="alias-preview-row">
          <Avatar name={alias.trim() || person.name} />
          <div className="friend-row-info">
            <strong>{person.name}</strong>
            {person.email && <span className="muted friend-email">{person.email}</span>}
          </div>
        </div>
        <Field label={t.friends.aliasFieldLabel} hint={t.friends.aliasHint}>
          <input
            name="alias"
            type="text"
            value={alias}
            onChange={(event) => setAlias(event.target.value)}
            maxLength={80}
            autoComplete="off"
            placeholder={t.friends.aliasPlaceholder}
          />
        </Field>
        <div className="sheet-actions sheet-actions--wrap">
          {person.alias?.trim() && (
            <Button
              variant="secondary"
              disabled={operation.busy}
              onClick={() => {
                hapticSelection()
                setAlias('')
                saveAlias('')
              }}
            >
              {t.friends.clearAliasBtn}
            </Button>
          )}
          <Button onClick={onClose}>{t.app.cancel}</Button>
          <Button type="submit" variant="primary">
            {t.friends.saveAliasBtn}
          </Button>
        </div>
      </Form>
    </BottomSheet>
  )
}

export function Friends({
  state,
  action,
  view,
  setView,
  onCalendar,
}: {
  state: Snapshot
  action: Action
  view: FriendsView
  setView: (view: FriendsView) => void
  onCalendar: (id: string) => void
}) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const [editingFriendId, setEditingFriendId] = useState<string | null>(null)
  const friends = friendsOf(state)
  const filteredFriends = friends.filter((person) => matchesPerson(person, query))
  const editingFriend = editingFriendId ? friends.find((item) => item.id === editingFriendId) : undefined
  const invites = state.invites.filter((item) => item.from === state.viewer || item.to === state.viewer)
  const pending = pendingInviteCount(state)

  return (
    <div className="page-stack">
      <div className="sticky-filters">
        <SegmentedControl
          label={t.friends.categoryLabel}
          value={view}
          onChange={setView}
          options={[
            ['friends', t.friends.myFriendsTab(friends.length)],
            ['invites', t.friends.invitesTab(pending)],
          ]}
        />
        {view === 'friends' && friends.length > 0 && (
          <div className="friend-search-box">
            <Search size={16} className="friend-search-icon" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.friends.searchPlaceholder}
              aria-label={t.friends.searchAria}
            />
            {query && (
              <button
                type="button"
                className="friend-search-clear"
                aria-label={t.app.close}
                onClick={() => setQuery('')}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {view === 'friends' ? (
        <div className="record-list">
          {filteredFriends.map((person) => {
            const label = displayName(person, locale)
            const hasAlias = Boolean(person.alias?.trim())
            return (
              <article className="card friend-row-card" key={person.id}>
                <div className="friend-row-main">
                  <Avatar name={label} />
                  <div className="friend-row-info">
                    <div className="friend-name-line">
                      <h2>{label}</h2>
                      <Badge tone="green">{t.friends.mutualBadge}</Badge>
                    </div>
                    {hasAlias && (
                      <span className="friend-origin-name">{t.friends.originalName(person.name)}</span>
                    )}
                    {person.email && <p className="muted friend-email">{person.email}</p>}
                    {person.region && (
                      <span className="friend-region">
                        <Globe2 size={13} aria-hidden="true" />
                        {person.region}
                      </span>
                    )}
                  </div>
                </div>
                <div className="friend-row-actions">
                  <Button
                    variant="quiet"
                    className="mini-action-btn"
                    aria-label={t.friends.editAliasAria(label)}
                    onClick={() => {
                      hapticSelection()
                      setEditingFriendId(person.id)
                    }}
                  >
                    <Pencil size={13} aria-hidden="true" />
                    <span>{t.friends.setAlias}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    className="compact-btn"
                    onClick={() => {
                      hapticSelection()
                      onCalendar(person.id)
                    }}
                  >
                    <span>{t.friends.viewCalendar}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="record-list">
          {invites.map((item) => (
            <InvitationRow key={item.id} {...{ item, state, action }} />
          ))}
        </div>
      )}

      {view === 'friends' && friends.length > 0 && !filteredFriends.length && (
        <Card>
          <Empty title={t.friends.noMatchingFriends}>{t.friends.noMatchingFriendsDesc}</Empty>
        </Card>
      )}

      {!(view === 'friends' ? friends : invites).length && (
        <Card>
          <Empty title={view === 'friends' ? t.friends.emptyFriendsTitle : t.friends.emptyInvitesTitle}>
            {t.friends.emptyDesc}
          </Empty>
        </Card>
      )}

      {editingFriend && (
        <AliasForm
          key={editingFriend.id}
          person={editingFriend}
          action={action}
          onClose={() => setEditingFriendId(null)}
        />
      )}
    </div>
  )
}

export function InviteForm({
  action,
  onClose,
  onSent,
}: {
  action: Action
  onClose: () => void
  onSent: () => void
}) {
  const { t } = useI18n()
  const operation = useOperation()
  return (
    <BottomSheet
      title={t.friends.inviteModalTitle}
      description={t.friends.inviteModalDesc}
      onClose={onClose}
      busy={operation.busy}
    >
      <Form
        id="invite-form"
        busy={operation.busy}
        error={operation.error}
        onSubmit={(data) =>
          void operation.run(async () => {
            await action(
              '/api/friends/invite',
              { email: fieldValue(data, 'email').trim().toLowerCase() },
              t.friends.inviteSentToast,
            )
            onSent()
            onClose()
          })
        }
      >
        <Field label={t.friends.friendEmailLabel}>
          <input
            name="email"
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            required
            maxLength={254}
            placeholder="you@example.com"
          />
        </Field>
        <Notice>
          <UserRoundPlus size={17} aria-hidden="true" />
          <span>{t.friends.inviteNotice}</span>
        </Notice>
        <div className="sheet-actions">
          <Button onClick={onClose}>{t.app.cancel}</Button>
          <Button type="submit" variant="primary">
            {t.friends.sendInviteBtn}
          </Button>
        </div>
      </Form>
    </BottomSheet>
  )
}
