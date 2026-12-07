import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Globe,
  KeyRound,
  LogOut,
  Mail,
  Server,
  SlidersHorizontal,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Snapshot } from '../../api/types'
import { getServerUrl } from '../../api/server'
import type { Action } from '../../app/useWorkspace'
import { HoursFields } from '../../components/HoursFields'
import { ServerConfigForm } from '../../components/ServerConfigSheet'
import {
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  Field,
  Form,
  Notice,
  SegmentedControl,
} from '../../components/ui'
import { useOperation } from '../../components/useOperation'
import { zonesFor } from '../../lib/copy'
import { fieldValue } from '../../lib/forms'
import { useI18n } from '../../lib/i18n'
import { person } from '../../lib/snapshot'
import { zoneLabel } from '../../lib/time'
import {
  checkNotificationPermission,
  requestNotificationPermission,
  type NotificationPermissionState,
} from '../../native/notifications'
import { hapticSelection, subscribeAppResume } from '../../native/platform'
import { AISettings } from './AISettings'

export type SettingsSection = null | 'general' | 'notifications' | 'ai' | 'server'

function GeneralForm({ state, zone, action }: { state: Snapshot; zone: string; action: Action }) {
  const { locale, t } = useI18n()
  const prefs = state.preferences[state.viewer]
  const operation = useOperation()
  const zones = zonesFor(locale)

  return (
    <Card className="settings-section-card">
      <Form
        id="settings-form"
        busy={operation.busy}
        error={operation.error}
        onSubmit={(data) =>
          void operation.run(() =>
            action(
              '/api/preferences',
              {
                timezone: fieldValue(data, 'timezone'),
                visibility: fieldValue(data, 'visibility'),
                defaultAvailability: {
                  enabled: !data.has('defaultClosed'),
                  start: fieldValue(data, 'defaultStart'),
                  end: fieldValue(data, 'defaultEnd'),
                },
              },
              t.settings.savedToast,
              fieldValue(data, 'timezone') !== zone ? '' : undefined,
            ),
          )
        }
      >
        <section className="form-group">
          <h3 className="section-label">
            <Clock3 size={17} aria-hidden="true" />
            <span>{t.settings.defaultHoursTitle}</span>
          </h3>
          <HoursFields
            prefix="default"
            start={prefs?.defaultAvailability.start || '09:00'}
            end={prefs?.defaultAvailability.end || '21:00'}
          />
          <label className="checkbox-row">
            <input
              type="checkbox"
              name="defaultClosed"
              defaultChecked={!prefs?.defaultAvailability.enabled}
            />
            <span>{t.settings.pauseDefaultCheck}</span>
          </label>
          <p className="muted">{t.settings.pauseDefaultHint}</p>
        </section>

        <Field label={t.settings.timezoneLabel} hint={t.settings.timezoneHint}>
          <select name="timezone" defaultValue={zone}>
            {zones.map(([id, name]) => (
              <option key={id} value={id}>
                {name} · {id}
              </option>
            ))}
          </select>
        </Field>

        <section className="form-group" role="group" aria-label={t.settings.defaultVisibilityLabel}>
          <h3>{t.settings.defaultVisibilityLabel}</h3>
          <label className="checkbox-row">
            <input
              type="radio"
              name="visibility"
              value="private"
              defaultChecked={prefs?.visibility !== 'public-name'}
            />
            <span>{t.settings.visibilityPrivate}</span>
          </label>
          <label className="checkbox-row">
            <input
              type="radio"
              name="visibility"
              value="public-name"
              defaultChecked={prefs?.visibility === 'public-name'}
            />
            <span>{t.settings.visibilityPublicName}</span>
          </label>
        </section>

        <Button type="submit" variant="primary" className="btn--block">
          {operation.busy ? t.app.working : t.settings.saveBtn}
        </Button>
      </Form>
    </Card>
  )
}

function NotificationSettings({ state, action }: { state: Snapshot; action: Action }) {
  const { t } = useI18n()
  const operation = useOperation()
  const [permission, setPermission] = useState<NotificationPermissionState>('prompt')
  const [permissionError, setPermissionError] = useState('')
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false)

  const systemEnabled = state.notificationsEnabled.system
  const emailEnabled = state.notificationsEnabled.email

  useEffect(() => {
    let active = true
    const syncPermission = () => {
      void checkNotificationPermission().then((next) => {
        if (!active) return
        setPermission(next)
        if (next === 'granted') setPermissionError('')
      })
    }
    syncPermission()
    const unsubscribe = subscribeAppResume(syncPermission)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  function handleToggleSystem() {
    if (operation.busy) return
    hapticSelection()
    setPermissionError('')
    if (systemEnabled) {
      setConfirmDisableOpen(true)
      return
    }
    void operation.run(async () => {
      const result = await requestNotificationPermission()
      setPermission(result)
      if (result === 'granted') {
        await action(
          '/api/preferences/notifications',
          { systemNotifications: true },
          t.settings.systemEnabledToast,
        )
      } else if (result === 'unsupported') {
        setPermissionError(t.settings.permissionUnsupportedNotice)
      } else {
        setPermissionError(t.settings.permissionDeniedNotice)
      }
    })
  }

  function handleConfirmDisableSystem() {
    void operation.run(async () => {
      await action(
        '/api/preferences/notifications',
        { systemNotifications: false },
        t.settings.systemDisabledToast,
      )
      setConfirmDisableOpen(false)
    })
  }

  function handleToggleEmail() {
    if (operation.busy) return
    hapticSelection()
    const next = !emailEnabled
    void operation.run(() =>
      action(
        '/api/preferences/notifications',
        { emailNotifications: next },
        next ? t.settings.emailEnabledToast : t.settings.emailDisabledToast,
      ),
    )
  }

  return (
    <>
      <Card className="settings-section-card">
        <p className="muted">{t.settings.notificationsIntro}</p>

        <div className="setting-toggle-row">
          <div className="setting-toggle-info">
            <span className="setting-status-left">
              <Bell size={18} aria-hidden="true" />
              <strong>{t.settings.inAppMessages}</strong>
              <Badge tone={systemEnabled ? 'green' : 'neutral'}>
                {systemEnabled ? t.settings.statusOn : t.settings.statusOff}
              </Badge>
            </span>
            <p className="setting-toggle-desc">{t.settings.inAppMessagesDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={systemEnabled}
            aria-label={t.settings.inAppMessages}
            className={`toggle-switch${systemEnabled ? ' is-on' : ''}`}
            disabled={operation.busy}
            onClick={handleToggleSystem}
          >
            <span className="toggle-thumb" aria-hidden="true" />
          </button>
        </div>

        {(permissionError || (systemEnabled && permission === 'denied')) && (
          <Notice error>{permissionError || t.settings.permissionDeniedNotice}</Notice>
        )}

        <div className="setting-toggle-row">
          <div className="setting-toggle-info">
            <span className="setting-status-left">
              <Mail size={18} aria-hidden="true" />
              <strong>{t.settings.bookingEmails}</strong>
              <Badge tone={emailEnabled ? 'green' : 'neutral'}>
                {emailEnabled ? t.settings.statusOn : t.settings.statusOff}
              </Badge>
            </span>
            <p className="setting-toggle-desc">{t.settings.bookingEmailsDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={emailEnabled}
            aria-label={t.settings.bookingEmails}
            className={`toggle-switch${emailEnabled ? ' is-on' : ''}`}
            disabled={operation.busy}
            onClick={handleToggleEmail}
          >
            <span className="toggle-thumb" aria-hidden="true" />
          </button>
        </div>

        {operation.error && <Notice error>{operation.error}</Notice>}
        <Notice>{t.settings.mailFailureNotice}</Notice>
      </Card>

      {confirmDisableOpen && (
        <BottomSheet
          title={t.settings.disableSystemTitle}
          description={t.settings.disableSystemDesc}
          busy={operation.busy}
          onClose={() => setConfirmDisableOpen(false)}
        >
          <div className="sheet-stack">
            {operation.error && <Notice error>{operation.error}</Notice>}
            <div className="sheet-actions">
              <Button
                variant="secondary"
                disabled={operation.busy}
                onClick={() => setConfirmDisableOpen(false)}
              >
                {t.settings.keepEnabledBtn}
              </Button>
              <Button
                variant="danger"
                disabled={operation.busy}
                onClick={handleConfirmDisableSystem}
              >
                {operation.busy ? t.app.working : t.settings.confirmDisableBtn}
              </Button>
            </div>
          </div>
        </BottomSheet>
      )}
    </>
  )
}

export function Settings({
  state,
  zone,
  action,
  section,
  onSectionChange,
  onSessionExpired,
  onServerChanged,
}: {
  state: Snapshot
  zone: string
  action: Action
  section: SettingsSection
  onSectionChange: (next: SettingsSection) => void
  onSessionExpired: () => void
  onServerChanged: () => void
}) {
  const { locale, t, setLocale } = useI18n()
  const operation = useOperation()
  const me = person(state, state.viewer)
  const prefs = state.preferences[state.viewer]

  if (section !== null) {
    const titleMap = {
      general: t.settings.tabGeneral,
      notifications: t.settings.tabNotifications,
      ai: t.settings.tabAI,
      server: t.settings.tabServer,
    }
    return (
      <div className="page-stack">
        <div className="subpage-bar">
          <Button
            variant="quiet"
            className="back-btn"
            onClick={() => {
              hapticSelection()
              onSectionChange(null)
            }}
          >
            <ChevronLeft size={19} aria-hidden="true" />
            <span>{t.app.back}</span>
          </Button>
          <h2>{titleMap[section]}</h2>
        </div>

        {section === 'general' && <GeneralForm {...{ state, zone, action }} />}

        {section === 'notifications' && <NotificationSettings {...{ state, action }} />}

        {section === 'ai' && (
          <AISettings csrf={state.csrf} zone={zone} onSessionExpired={onSessionExpired} />
        )}

        {section === 'server' && (
          <Card className="settings-section-card">
            <ServerConfigForm onSaved={onServerChanged} />
          </Card>
        )}
      </div>
    )
  }

  const hoursLabel = prefs
    ? t.settings.summarySchedule(
        `${prefs.defaultAvailability.start}–${prefs.defaultAvailability.end}`,
        prefs.defaultAvailability.enabled,
      )
    : ''

  return (
    <div className="page-stack">
      {/* Profile Hero Card */}
      <Card className="profile-hero-card">
        <Avatar name={me?.name || ''} size="lg" />
        <div className="profile-hero-info">
          <h2>{me?.name}</h2>
          {me?.email && <p className="muted">{me.email}</p>}
          <Badge tone="blue">{zoneLabel(zone, locale)}</Badge>
        </div>
      </Card>

      {/* Group 1: Schedule & Preferences */}
      <div className="settings-group">
        <h3 className="group-heading">{t.settings.groupPreferences}</h3>
        <Card className="menu-card">
          <button
            type="button"
            className="menu-row"
            onClick={() => {
              hapticSelection()
              onSectionChange('general')
            }}
          >
            <span className="menu-icon menu-icon--coral">
              <SlidersHorizontal size={18} aria-hidden="true" />
            </span>
            <span className="menu-text">
              <strong>{t.settings.tabGeneral}</strong>
              {hoursLabel && <small>{hoursLabel}</small>}
            </span>
            <ChevronRight size={18} className="menu-chevron" aria-hidden="true" />
          </button>

          <div className="menu-row menu-row--static">
            <span className="menu-icon menu-icon--blue">
              <Globe size={18} aria-hidden="true" />
            </span>
            <span className="menu-text">
              <strong>{t.language.label}</strong>
              <small>{t.language.hint}</small>
            </span>
            <SegmentedControl
              compact
              label={t.language.label}
              value={locale}
              onChange={(next) => setLocale(next)}
              options={[
                ['zh-CN', '中文'],
                ['en', 'EN'],
              ]}
            />
          </div>

          <button
            type="button"
            className="menu-row"
            onClick={() => {
              hapticSelection()
              onSectionChange('notifications')
            }}
          >
            <span className="menu-icon menu-icon--green">
              <Bell size={18} aria-hidden="true" />
            </span>
            <span className="menu-text">
              <strong>{t.settings.tabNotifications}</strong>
              <small>
                {t.settings.notificationSummary(
                  state.notificationsEnabled.system,
                  state.notificationsEnabled.email,
                )}
              </small>
            </span>
            <ChevronRight size={18} className="menu-chevron" aria-hidden="true" />
          </button>
        </Card>
      </div>

      {/* Group 2: App & Connections */}
      <div className="settings-group">
        <h3 className="group-heading">{t.settings.groupApp}</h3>
        <Card className="menu-card">
          <button
            type="button"
            className="menu-row"
            onClick={() => {
              hapticSelection()
              onSectionChange('server')
            }}
          >
            <span className="menu-icon menu-icon--slate">
              <Server size={18} aria-hidden="true" />
            </span>
            <span className="menu-text">
              <strong>{t.settings.tabServer}</strong>
              <small className="truncate">{getServerUrl() || t.server.currentDefault}</small>
            </span>
            <ChevronRight size={18} className="menu-chevron" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="menu-row"
            onClick={() => {
              hapticSelection()
              onSectionChange('ai')
            }}
          >
            <span className="menu-icon menu-icon--amber">
              <KeyRound size={18} aria-hidden="true" />
            </span>
            <span className="menu-text">
              <strong>{t.settings.tabAI}</strong>
              <small>Skill &amp; API Tokens</small>
            </span>
            <ChevronRight size={18} className="menu-chevron" aria-hidden="true" />
          </button>
        </Card>
      </div>

      <Notice>{t.settings.loginMethodsNotice}</Notice>
      {operation.error && <Notice error>{operation.error}</Notice>}

      <Button
        variant="danger"
        className="btn--block signout-btn"
        disabled={operation.busy}
        onClick={() => void operation.run(() => action('/api/auth/logout', {}))}
      >
        <LogOut size={17} aria-hidden="true" />
        <span>{t.settings.signOut}</span>
      </Button>
    </div>
  )
}
