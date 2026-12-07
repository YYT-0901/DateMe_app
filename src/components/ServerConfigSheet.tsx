import { CheckCircle2, Globe2, Server, WifiOff } from 'lucide-react'
import { useState } from 'react'
import {
  getServerUrl,
  isNativeApp,
  normalizeServerUrl,
  setServerUrl,
  testServerHealth,
} from '../api/server'
import { useI18n } from '../lib/i18n'
import { hapticNotification } from '../native/platform'
import { BottomSheet, Button, Field, Notice } from './ui'

export function ServerConfigForm({
  onSaved,
}: {
  onSaved?: (url: string) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(() => getServerUrl())
  const [testing, setTesting] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  async function handleTest() {
    setTesting(true)
    setStatus(null)
    const result = await testServerHealth(draft)
    setTesting(false)
    if (result.ok) {
      hapticNotification('success')
      setStatus({ ok: true, text: t.server.testSuccess })
    } else {
      hapticNotification('error')
      setStatus({ ok: false, text: t.server.testFailed })
    }
  }

  function handleSave() {
    const normalized = normalizeServerUrl(draft)
    if (normalized === null || (isNativeApp() && !normalized)) {
      setStatus({ ok: false, text: t.server.invalidUrl })
      return
    }
    setServerUrl(normalized)
    setDraft(normalized)
    hapticNotification('success')
    setStatus({ ok: true, text: t.server.savedToast })
    onSaved?.(normalized)
  }

  return (
    <div className="server-config">
      <div className="server-current">
        <Server size={16} aria-hidden="true" />
        <span>{getServerUrl() || t.server.currentDefault}</span>
      </div>
      <Field label={t.server.label} hint={t.server.hint}>
        <input
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={t.server.placeholder}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setStatus(null)
          }}
        />
      </Field>
      {status && (
        <Notice error={!status.ok}>
          {status.ok ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <WifiOff size={16} aria-hidden="true" />
          )}
          <span>{status.text}</span>
        </Notice>
      )}
      <div className="sheet-actions">
        <Button disabled={testing} onClick={() => void handleTest()}>
          <Globe2 size={16} aria-hidden="true" />
          {testing ? t.server.testing : t.server.testBtn}
        </Button>
        <Button variant="primary" disabled={testing} onClick={handleSave}>
          {t.server.saveBtn}
        </Button>
      </div>
      {!isNativeApp() && getServerUrl() && (
        <Button
          variant="quiet"
          onClick={() => {
            setServerUrl('')
            setDraft('')
            setStatus({ ok: true, text: t.server.savedToast })
            onSaved?.('')
          }}
        >
          {t.server.resetBtn}
        </Button>
      )}
    </div>
  )
}

export function ServerConfigSheet({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  return (
    <BottomSheet title={t.server.title} description={t.server.subtitle} onClose={onClose}>
      <ServerConfigForm
        onSaved={() => {
          onSaved()
          onClose()
        }}
      />
    </BottomSheet>
  )
}
