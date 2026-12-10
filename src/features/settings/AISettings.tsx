import { Copy, Download, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, request } from '../../api/client'
import { isNativeApp, resolveApiUrl } from '../../api/server'
import type { AccessToken, TokenEvent, TokenSettings } from '../../api/types'
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Empty,
  Field,
  Form,
  Notice,
} from '../../components/ui'
import { useOperation } from '../../components/useOperation'
import { errorMessage, InputError } from '../../lib/copy'
import { fieldValue } from '../../lib/forms'
import { useI18n } from '../../lib/i18n'
import { timestamp } from '../../lib/time'
import { hapticNotification, openExternalUrl } from '../../native/platform'

type Preset = 'read' | 'scheduling' | 'all' | 'custom'
const presetScopes = (scopes: string[], preset: Preset) =>
  scopes.filter(
    (scope) =>
      preset === 'all' || scope.endsWith(':read') || (preset === 'scheduling' && scope === 'bookings:write'),
  )
const tokenPath = (id: string) => `/api/ai/tokens/${encodeURIComponent(id)}` as const

function TokenCard({
  token,
  zone,
  api,
  onRevoke,
}: {
  token: AccessToken
  zone: string
  api: typeof request
  onRevoke: () => void
}) {
  const { locale, t } = useI18n()
  const operation = useOperation()
  const [events, setEvents] = useState<TokenEvent[] | null>(null)
  const [expanded, setExpanded] = useState(false)
  return (
    <article className="ai-token-card">
      <div className="between">
        <h3>{token.name}</h3>
        <Badge tone={token.status === 'active' ? 'green' : 'neutral'}>
          {t.ai.tokenStatus[token.status]}
        </Badge>
      </div>
      <code className="selectable token-prefix">{token.prefix}…</code>
      <p className="muted token-scopes">
        {token.scopes.map((scope) => t.ai.scopes[scope] || scope).join(t.ai.scopeSeparator)}
      </p>
      <dl className="facts">
        <div className="fact-row">
          <dt>{t.ai.createdAt}</dt>
          <dd>{timestamp(token.created_at, zone, locale)}</dd>
        </div>
        <div className="fact-row">
          <dt>{t.ai.expiresAt}</dt>
          <dd>{timestamp(token.expires_at, zone, locale)}</dd>
        </div>
        <div className="fact-row">
          <dt>{t.ai.lastUsed}</dt>
          <dd>
            {token.last_used_at ? timestamp(token.last_used_at, zone, locale) : '—'}{' '}
            {token.last_version && `(${token.last_version})`}
          </dd>
        </div>
      </dl>
      <div className="sheet-actions">
        <Button
          aria-expanded={expanded}
          disabled={operation.busy}
          onClick={() => {
            if (expanded) {
              setExpanded(false)
              return
            }
            void operation.run(async () => {
              setEvents((await api<{ events: TokenEvent[] }>(`${tokenPath(token.id)}/events`)).events)
              setExpanded(true)
            })
          }}
        >
          {t.ai.recentActivity}
        </Button>
        {token.status === 'active' && (
          <Button variant="danger" onClick={onRevoke}>
            {t.ai.revokeToken}
          </Button>
        )}
      </div>
      {operation.error && <Notice error>{operation.error}</Notice>}
      {expanded &&
        (events?.length ? (
          <ul className="event-log">
            {events.map((event) => (
              <li key={event.request_id}>
                <code className="selectable">
                  {event.method} {event.route}
                </code>
                <span>
                  {timestamp(event.at, zone, locale)} · {event.result} · {event.duration_ms} ms
                </span>
                <small>{t.ai.requestId(event.request_id)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t.ai.noEvents}</p>
        ))}
    </article>
  )
}

type TokenVerification = { challenge: string; retryAt: number }

function CreateTokenSheet({
  availableScopes,
  verification,
  api,
  onVerification,
  onCreated,
  onClose,
}: {
  availableScopes: string[]
  verification: TokenVerification
  api: typeof request
  onVerification: (verification: TokenVerification) => void
  onCreated: (result: { secret: string; token: AccessToken }) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const operation = useOperation()
  const [preset, setPreset] = useState<Preset>('read')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [clock, setClock] = useState(Date.now)
  const scopes = selected ?? presetScopes(availableScopes, preset)
  const remaining = Math.max(0, Math.ceil((verification.retryAt - clock) / 1000))
  const coolingDown = remaining > 0

  useEffect(() => {
    if (!coolingDown) return
    const timer = window.setInterval(() => setClock(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [coolingDown])

  return (
    <BottomSheet
      title={t.ai.createModalTitle}
      description={t.ai.createModalDesc}
      busy={operation.busy}
      onClose={onClose}
    >
      <Form
        busy={operation.busy}
        error={operation.error}
        onSubmit={(data) =>
          void operation.run(async () => {
            const code = fieldValue(data, 'code').trim()
            if (!verification.challenge && code.length !== 4) throw new InputError(t.ai.missingEmailCode)
            const result = await api<{ secret: string; token: AccessToken }>('/api/ai/tokens', {
              name: fieldValue(data, 'name').trim(),
              scopes,
              expires_in_days: Number(fieldValue(data, 'days')),
              challenge: verification.challenge,
              code,
              acknowledged: data.has('acknowledged'),
            })
            hapticNotification('success')
            onCreated(result)
          })
        }
      >
        <div className="field-row">
          <Field label={t.ai.tokenName}>
            <input name="name" maxLength={80} required />
          </Field>
          <Field label={t.ai.validDays}>
            <input name="days" type="number" inputMode="numeric" min={1} max={365} defaultValue={90} required />
          </Field>
        </div>
        <Field label={t.ai.presetLabel}>
          <select
            name="preset"
            value={preset}
            onChange={(event) => {
              setPreset(event.target.value as Preset)
              setSelected(null)
            }}
          >
            <option value="read">{t.ai.presetRead}</option>
            <option value="scheduling">{t.ai.presetScheduling}</option>
            <option value="all">{t.ai.presetAll}</option>
            <option value="custom" disabled>
              {t.ai.presetCustom}
            </option>
          </select>
        </Field>
        <div className="scope-list" role="group" aria-label={t.ai.scopesGroupAria}>
          {availableScopes.map((scope) => (
            <label className="checkbox-row" key={scope}>
              <input
                type="checkbox"
                name="scope"
                value={scope}
                checked={scopes.includes(scope)}
                onChange={(event) => {
                  setSelected(
                    event.target.checked ? [...scopes, scope] : scopes.filter((value) => value !== scope),
                  )
                  setPreset('custom')
                }}
              />
              <span>{t.ai.scopes[scope] || scope}</span>
            </label>
          ))}
        </div>
        <div className="code-row">
          <Field label={t.ai.emailCode}>
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{4,6}"
              maxLength={6}
              autoComplete="one-time-code"
              required
            />
          </Field>
          <Button
            className="code-send-btn"
            disabled={coolingDown}
            onClick={() =>
              void operation.run(async () => {
                const result = await api<{ challenge: string; retryAfter: number }>(
                  '/api/ai/tokens/code',
                  {},
                )
                const now = Date.now()
                setClock(now)
                onVerification({
                  challenge: result.challenge,
                  retryAt: now + result.retryAfter * 1000,
                })
              })
            }
          >
            {coolingDown ? t.ai.resendIn(remaining) : t.ai.sendCode}
          </Button>
        </div>
        <label className="checkbox-row">
          <input name="acknowledged" type="checkbox" required />
          <span>{t.ai.acknowledgeOnce}</span>
        </label>
        {verification.challenge && (
          <p className="muted status-note" role="status">
            {t.ai.codeSentStatus}
          </p>
        )}
        <div className="sheet-actions">
          <Button onClick={onClose}>{t.app.cancel}</Button>
          <Button type="submit" variant="primary">
            {t.ai.createTokenBtn}
          </Button>
        </div>
      </Form>
    </BottomSheet>
  )
}

export function AISettings({
  csrf,
  zone,
  onSessionExpired,
}: {
  csrf: string
  zone: string
  onSessionExpired: () => void
}) {
  const { t } = useI18n()
  const [info, setInfo] = useState<TokenSettings | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [creating, setCreating] = useState(false)
  const [verification, setVerification] = useState<TokenVerification>({ challenge: '', retryAt: 0 })
  const [secret, setSecret] = useState('')
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState('')
  const [revoke, setRevoke] = useState<AccessToken | null>(null)
  const secretPanel = useRef<HTMLDivElement>(null)
  const revocation = useOperation()

  useEffect(() => {
    let active = true
    void request<TokenSettings>('/api/ai/tokens').then(
      (result) => {
        if (active) setInfo(result)
      },
      (failure) => {
        if (!active) return
        if (failure instanceof ApiError && failure.status === 401) onSessionExpired()
        else setLoadError(errorMessage(failure))
      },
    )
    return () => {
      active = false
    }
  }, [loadAttempt, onSessionExpired])

  useEffect(() => {
    if (secret) secretPanel.current?.scrollIntoView({ block: 'nearest' })
  }, [secret])

  async function api<T>(path: `/api/${string}`, body?: object) {
    try {
      return await request<T>(path, body, csrf)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onSessionExpired()
      throw failure
    }
  }

  if (!info)
    return loadError ? (
      <Notice error>
        <span>{loadError}</span>
        <Button
          variant="quiet"
          onClick={() => {
            setLoadError('')
            setLoadAttempt(loadAttempt + 1)
          }}
        >
          {t.app.retry}
        </Button>
      </Notice>
    ) : (
      <Card className="loading-card">
        <p role="status">{t.ai.loading}</p>
      </Card>
    )

  const skillHref = resolveApiUrl('/api/ai/skill')

  return (
    <div className="page-stack">
      <Card className="settings-section-card">
        <h3 className="section-label">
          <Download size={17} aria-hidden="true" />
          <span>{t.ai.downloadSkillTitle}</span>
        </h3>
        <p className="muted">{t.ai.downloadSkillDesc}</p>
        <dl className="facts">
          <div className="fact-row">
            <dt>{t.ai.apiBase}</dt>
            <dd>
              <code className="selectable break-all">{info.api_base}</code>
            </dd>
          </div>
          <div className="fact-row">
            <dt>{t.ai.sha256}</dt>
            <dd>
              <code className="selectable break-all">{info.skill.sha256}</code>
            </dd>
          </div>
        </dl>
        {isNativeApp() ? (
          <Button
            className="btn--block"
            onClick={() => void openExternalUrl(skillHref)}
          >
            <Download size={16} aria-hidden="true" />
            <span>{t.ai.downloadSkillBtn(info.skill.version)}</span>
          </Button>
        ) : (
          <a className="btn btn--secondary btn--block" href={skillHref} download>
            <Download size={16} aria-hidden="true" />
            <span>{t.ai.downloadSkillBtn(info.skill.version)}</span>
          </a>
        )}
      </Card>

      {status && (
        <Notice>
          <span role="status" aria-live="polite">
            {status}
          </span>
        </Notice>
      )}

      {secret && (
        <div ref={secretPanel}>
          <Card className="settings-section-card ai-secret-card">
            <h3>{t.ai.copyTokenTitle}</h3>
            <Notice>{t.ai.copyTokenNotice}</Notice>
            <Field label={t.ai.tokenFieldLabel}>
              <input
                className="selectable"
                type={show ? 'text' : 'password'}
                value={secret}
                readOnly
                autoComplete="off"
              />
            </Field>
            <div className="sheet-actions sheet-actions--wrap">
              <Button onClick={() => setShow(!show)}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
                <span>{show ? t.ai.hideToken : t.ai.showToken}</span>
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(secret)
                    hapticNotification('success')
                    setStatus(t.ai.copiedStatus)
                  } catch {
                    setStatus(t.ai.clipboardErrorStatus)
                  }
                }}
              >
                <Copy size={16} aria-hidden="true" />
                <span>{t.ai.copyBtn}</span>
              </Button>
              <Button
                onClick={() => {
                  setSecret('')
                  setShow(false)
                }}
              >
                {t.app.close}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <Card className="settings-section-card">
        <div className="between">
          <h3 className="section-label">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>{t.ai.manageTokensTitle}</span>
          </h3>
          <Button
            variant="primary"
            className="compact-btn"
            aria-haspopup="dialog"
            onClick={() => setCreating(true)}
          >
            <KeyRound size={15} aria-hidden="true" />
            <span>{t.ai.createAccessTokenBtn}</span>
          </Button>
        </div>
        <div className="token-list">
          {info.tokens.map((token) => (
            <TokenCard key={token.id} {...{ token, zone, api }} onRevoke={() => setRevoke(token)} />
          ))}
        </div>
        {!info.tokens.length && <Empty title={t.ai.noTokensTitle} />}
      </Card>

      {creating && (
        <CreateTokenSheet
          availableScopes={info.scopes}
          verification={verification}
          api={api}
          onVerification={setVerification}
          onClose={() => setCreating(false)}
          onCreated={({ secret: createdSecret, token }) => {
            setInfo((previous) => previous && { ...previous, tokens: [token, ...previous.tokens] })
            setSecret(createdSecret)
            setShow(false)
            setVerification((previous) => ({ ...previous, challenge: '' }))
            setCreating(false)
            setStatus(t.ai.tokenCreatedStatus)
          }}
        />
      )}

      {revoke && (
        <BottomSheet
          title={t.ai.revokeModalTitle}
          description={t.ai.revokeModalDesc(revoke.name)}
          busy={revocation.busy}
          onClose={() => setRevoke(null)}
        >
          {revocation.error && <Notice error>{revocation.error}</Notice>}
          <div className="sheet-actions">
            <Button disabled={revocation.busy} onClick={() => setRevoke(null)}>
              {t.app.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={revocation.busy}
              onClick={() =>
                void revocation.run(async () => {
                  await api(`${tokenPath(revoke.id)}/revoke`, {})
                  setInfo(
                    (previous) =>
                      previous && {
                        ...previous,
                        tokens: previous.tokens.map((token) =>
                          token.id === revoke.id ? { ...token, status: 'revoked' } : token,
                        ),
                      },
                  )
                  setRevoke(null)
                  setStatus(t.ai.tokenRevokedStatus)
                })
              }
            >
              {t.ai.confirmRevoke}
            </Button>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
