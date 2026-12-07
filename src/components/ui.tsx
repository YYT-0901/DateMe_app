import * as Dialog from '@radix-ui/react-dialog'
import { Globe, X } from 'lucide-react'
import {
  forwardRef,
  useId,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from 'react'
import logoUrl from '../assets/logo.png'
import { statusLabel } from '../lib/copy'
import { useI18n } from '../lib/i18n'
import { hapticSelection } from '../native/platform'

export type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red'
const statusTone: Record<string, Tone> = {
  pending: 'amber',
  confirmed: 'green',
  accepted: 'green',
  approved: 'green',
  rejected: 'red',
  cancelled: 'neutral',
  withdrawn: 'neutral',
  expired: 'neutral',
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand${compact ? ' brand--compact' : ''}`}>
      <span className="brand-mark" aria-hidden="true">
        <img src={logoUrl} alt="" className="brand-logo" />
      </span>
      <span className="brand-name">DateMe</span>
    </span>
  )
}

export const Button = forwardRef<
  HTMLButtonElement,
  ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'danger' | 'quiet' }
>(function Button({ variant = 'secondary', className = '', type = 'button', ...props }, ref) {
  return <button ref={ref} type={type} className={`btn btn--${variant} ${className}`.trim()} {...props} />
})

export function LanguageToggle({
  onToggle,
  className = '',
}: {
  onToggle: () => void
  className?: string
}) {
  const { t } = useI18n()
  return (
    <Button
      variant="quiet"
      className={`lang-pill ${className}`.trim()}
      aria-label={t.language.switchAria}
      title={t.language.switchTitle}
      onClick={() => {
        hapticSelection()
        onToggle()
      }}
    >
      <Globe size={15} aria-hidden="true" />
      <span>{t.language.switchButton}</span>
    </Button>
  )
}

export function Card({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`card ${className}`.trim()}>{children}</section>
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function Status({ status }: { status: string }) {
  const { locale } = useI18n()
  return <Badge tone={statusTone[status] ?? 'neutral'}>{statusLabel(status, locale)}</Badge>
}

export function Notice({ error = false, children }: { error?: boolean; children: ReactNode }) {
  return (
    <div className={`notice${error ? ' notice--error' : ''}`} role={error ? 'alert' : undefined}>
      {children}
    </div>
  )
}

export function Avatar({
  name,
  size = 'md',
}: {
  name: string
  size?: 'sm' | 'md' | 'lg'
}) {
  return (
    <span className={`avatar avatar--${size}`} aria-hidden="true">
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  )
}

export function Form({
  onSubmit,
  busy,
  error,
  children,
  id,
}: {
  onSubmit: (data: FormData) => void
  busy: boolean
  error: string
  children: ReactNode
  id?: string
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!busy) onSubmit(new FormData(event.currentTarget))
  }
  return (
    <form className="form" id={id} onSubmit={submit} aria-busy={busy}>
      {error && <Notice error>{error}</Notice>}
      <fieldset disabled={busy}>{children}</fieldset>
    </form>
  )
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
}: {
  label: string
  value: T
  options: readonly (readonly [T, ReactNode])[]
  onChange: (value: T) => void
  compact?: boolean
}) {
  return (
    <div
      className={`segmented${compact ? ' segmented--compact' : ''}`}
      role="group"
      aria-label={label}
    >
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          className={`segmented-item${value === option ? ' is-active' : ''}`}
          aria-pressed={value === option}
          onClick={() => {
            if (option !== value) hapticSelection()
            onChange(option)
          }}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function BottomSheet({
  title,
  description,
  onClose,
  busy = false,
  fullHeight = false,
  headerActions,
  children,
}: {
  title: string
  description?: string
  onClose: () => void
  busy?: boolean
  fullHeight?: boolean
  headerActions?: ReactNode
  children: ReactNode
}) {
  const { t } = useI18n()
  const descId = useId()
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-scrim" />
        <Dialog.Content
          className={`sheet-content${fullHeight ? ' sheet-content--full' : ''}`}
          aria-describedby={description ? descId : undefined}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-header">
            <div className="sheet-heading">
              <Dialog.Title>{title}</Dialog.Title>
              {description && (
                <Dialog.Description id={descId}>{description}</Dialog.Description>
              )}
            </div>
            <div className="sheet-header-actions">
              {headerActions}
              <Button
                className="icon-btn"
                variant="quiet"
                aria-label={t.app.close}
                disabled={busy}
                onClick={onClose}
              >
                <X size={20} />
              </Button>
            </div>
          </div>
          <div className="sheet-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export { BottomSheet as Modal }
