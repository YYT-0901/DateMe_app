import { RefreshCw } from 'lucide-react'
import { useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { hapticImpact } from '../native/platform'

const THRESHOLD = 58
const MAX_PULL = 84

export function PullToRefresh({
  refreshing,
  disabled,
  onRefresh,
  children,
}: {
  refreshing: boolean
  disabled?: boolean
  onRefresh: () => Promise<unknown>
  children: ReactNode
}) {
  const { t } = useI18n()
  const [pull, setPull] = useState(0)
  const [armed, setArmed] = useState(false)
  const startY = useRef<number | null>(null)
  const container = useRef<HTMLDivElement>(null)

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (disabled || refreshing || event.touches.length !== 1) return
    const scroller = container.current?.closest('.mobile-main')
    if (scroller && scroller.scrollTop > 2) return
    startY.current = event.touches[0].clientY
    setArmed(false)
  }

  function onTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (startY.current === null || disabled || refreshing) return
    const scroller = container.current?.closest('.mobile-main')
    if (scroller && scroller.scrollTop > 2) {
      startY.current = null
      setPull(0)
      return
    }
    const delta = event.touches[0].clientY - startY.current
    if (delta <= 0) {
      setPull(0)
      return
    }
    const damped = Math.min(MAX_PULL, Math.round(delta * 0.45))
    setPull(damped)
    if (damped >= THRESHOLD && !armed) {
      setArmed(true)
      hapticImpact('medium')
    } else if (damped < THRESHOLD && armed) {
      setArmed(false)
    }
  }

  function onTouchEnd() {
    if (startY.current === null) return
    const shouldRefresh = pull >= THRESHOLD && !refreshing
    startY.current = null
    setPull(0)
    setArmed(false)
    if (shouldRefresh) {
      void onRefresh()
    }
  }

  const visibleHeight = refreshing ? 42 : pull

  return (
    <div
      ref={container}
      className="ptr-wrap"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div
        className={`ptr-indicator${refreshing ? ' is-refreshing' : ''}${armed ? ' is-armed' : ''}`}
        style={{ height: visibleHeight }}
        aria-hidden={!refreshing}
      >
        <span className="ptr-pill">
          <RefreshCw size={15} className={refreshing ? 'spin' : ''} aria-hidden="true" />
          <span>
            {refreshing
              ? t.app.refreshing
              : armed
                ? t.app.releaseToRefresh
                : t.app.pullToRefresh}
          </span>
        </span>
      </div>
      {children}
    </div>
  )
}
