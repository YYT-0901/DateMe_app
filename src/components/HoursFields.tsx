import * as Dialog from '@radix-ui/react-dialog'
import { Clock3, Minus, Plus } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { useI18n } from '../lib/i18n'
import { hapticSelection } from '../native/platform'
import { Button } from './ui'

type Step = 'hour' | 'minute'
type Boundary = 'start' | 'end'

const hours = Array.from({ length: 24 }, (_, hour) => hour)
const minuteMarks = Array.from({ length: 12 }, (_, index) => index * 5)
const pad = (value: number) => String(value).padStart(2, '0')
const wrap = (value: number, length: number) => (value + length) % length
const angleAt = (value: number, step: Step) => (step === 'hour' ? (value % 12) * 30 : value * 6)
const radiusAt = (value: number, step: Step) => (step === 'hour' && value >= 12 ? 23 : 39)

function Dial({ step, value, onPick }: { step: Step; value: number; onPick: (value: number) => void }) {
  const { t } = useI18n()
  const steps = { hour: t.clock.hourStep, minute: t.clock.minuteStep }
  const marks = step === 'hour' ? hours : minuteMarks
  const [focusIndex, setFocusIndex] = useState(() => {
    if (step === 'hour') return value === 24 ? 0 : value
    return Math.round(value / 5) % minuteMarks.length
  })
  const markers = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    markers.current[focusIndex]?.focus({ preventScroll: true })
  }, [focusIndex])

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        next = wrap(index - 1, marks.length)
        break
      case 'ArrowRight':
      case 'ArrowDown':
        next = wrap(index + 1, marks.length)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = marks.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    setFocusIndex(next)
  }

  function pickBetweenMinuteMarks(event: MouseEvent<HTMLDivElement>) {
    if (step !== 'minute' || event.target !== event.currentTarget) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    if (Math.hypot(x, y) < rect.width / 8) return
    hapticSelection()
    onPick(wrap(Math.round((Math.atan2(x, -y) * 30) / Math.PI), 60))
  }

  return (
    <div
      className={`clock-dial clock-dial--${step}`}
      role="group"
      aria-label={t.clock.dialAria(steps[step])}
      onClick={pickBetweenMinuteMarks}
    >
      {value !== 24 || step !== 'hour' ? (
        <span
          aria-hidden="true"
          className="clock-hand"
          style={{ width: `${radiusAt(value, step)}%`, transform: `rotate(${angleAt(value, step) - 90}deg)` }}
        />
      ) : null}
      <span className="clock-hub" aria-hidden="true" />
      {marks.map((mark, index) => {
        const angle = (angleAt(mark, step) * Math.PI) / 180
        const radius = radiusAt(mark, step)
        const position: CSSProperties = {
          left: `${50 + Math.sin(angle) * radius}%`,
          top: `${50 - Math.cos(angle) * radius}%`,
        }
        return (
          <button
            key={mark}
            ref={(node) => {
              markers.current[index] = node
            }}
            type="button"
            className={`clock-mark${step === 'hour' && mark >= 12 ? ' clock-mark--inner' : ''}`}
            style={position}
            aria-pressed={mark === value}
            aria-label={step === 'hour' ? t.clock.hourMarkAria(pad(mark)) : t.clock.minuteMarkAria(pad(mark))}
            tabIndex={index === focusIndex ? 0 : -1}
            onKeyDown={(event) => moveFocus(event, index)}
            onClick={() => {
              hapticSelection()
              setFocusIndex(index)
              onPick(mark)
            }}
          >
            {pad(mark)}
          </button>
        )
      })}
    </div>
  )
}

export function HoursFields({ start, end, prefix = '' }: { start: string; end: string; prefix?: string }) {
  const { t } = useI18n()
  const labels = { start: t.clock.startLabel, end: t.clock.endLabel }
  const [times, setTimes] = useState({ start, end })
  const [active, setActive] = useState<Boundary | null>(null)
  const [step, setStep] = useState<Step>('hour')
  const triggers = useRef<Partial<Record<Boundary, HTMLButtonElement | null>>>({})
  const opener = useRef<Boundary>('start')

  function renderEditor(boundary: Boundary) {
    const [hour, minute] = times[boundary].split(':').map(Number)
    function update(nextHour: number, nextMinute: number) {
      setTimes((current) => ({ ...current, [boundary]: `${pad(nextHour)}:${pad(nextMinute)}` }))
    }
    function pick(value: number) {
      if (step === 'hour') {
        update(value, minute)
        setStep('minute')
      } else {
        update(hour, value)
      }
    }
    return (
      <Dialog.Content
        className="sheet-content clock-sheet"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          triggers.current[opener.current]?.focus({ preventScroll: true })
        }}
      >
        <div className="sheet-handle-wrap" aria-hidden="true">
          <span className="sheet-handle" />
        </div>
        <div className="clock-editor-header">
          <Dialog.Title>{t.clock.clockTitle(labels[boundary])}</Dialog.Title>
          <div className="clock-readout" role="group" aria-label={t.clock.toggleUnitAria}>
            <Button
              variant="quiet"
              aria-label={t.clock.selectHourAria(pad(hour))}
              aria-pressed={step === 'hour'}
              onClick={() => setStep('hour')}
            >
              {pad(hour)}
            </Button>
            <span aria-hidden="true">:</span>
            <Button
              variant="quiet"
              aria-label={t.clock.selectMinuteAria(pad(minute))}
              aria-pressed={step === 'minute'}
              disabled={hour === 24}
              onClick={() => setStep('minute')}
            >
              {pad(minute)}
            </Button>
          </div>
        </div>
        <Dial key={`${boundary}-${step}`} step={step} value={step === 'hour' ? hour : minute} onPick={pick} />
        <div className="clock-editor-footer">
          {step === 'minute' && (
            <div className="clock-minute-step" role="group" aria-label={t.clock.fineTuneMinuteAria}>
              <Button aria-label={t.clock.minusMinuteAria} onClick={() => update(hour, wrap(minute - 1, 60))}>
                <Minus size={16} aria-hidden="true" />
              </Button>
              <output aria-label={t.clock.currentMinuteAria}>{pad(minute)}</output>
              <Button aria-label={t.clock.plusMinuteAria} onClick={() => update(hour, wrap(minute + 1, 60))}>
                <Plus size={16} aria-hidden="true" />
              </Button>
            </div>
          )}
          {step === 'hour' && boundary === 'end' && (
            <Button aria-pressed={hour === 24} onClick={() => update(24, 0)}>
              24:00
            </Button>
          )}
          <Dialog.Close asChild>
            <Button variant="primary" className="clock-done">
              {t.clock.done}
            </Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    )
  }

  return (
    <div className="availability-hours">
      <div className="field-row">
        {(['start', 'end'] as const).map((boundary) => (
          <div className="field" key={boundary}>
            <span className="field-label">{labels[boundary]}</span>
            <Button
              ref={(node) => {
                triggers.current[boundary] = node
              }}
              className="clock-trigger"
              aria-label={t.clock.triggerAria(labels[boundary], times[boundary])}
              aria-haspopup="dialog"
              onClick={() => {
                opener.current = boundary
                setActive(boundary)
                setStep('hour')
              }}
            >
              <span className="mono">{times[boundary]}</span>
              <Clock3 size={17} aria-hidden="true" />
            </Button>
            <input
              type="hidden"
              name={prefix ? `${prefix}${boundary === 'start' ? 'Start' : 'End'}` : boundary}
              value={times[boundary]}
            />
          </div>
        ))}
      </div>
      <Dialog.Root open={active !== null} onOpenChange={(open) => { if (!open) setActive(null) }}>
        {active && (
          <Dialog.Portal>
            <Dialog.Overlay className="sheet-scrim" />
            {renderEditor(active)}
          </Dialog.Portal>
        )}
      </Dialog.Root>
      <small className="field-hint">{t.clock.hint}</small>
    </div>
  )
}
