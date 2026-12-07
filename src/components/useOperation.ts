import { useRef, useState } from 'react'
import { errorMessage } from '../lib/copy'

export function useOperation() {
  const active = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(operation: () => Promise<void>) {
    if (active.current) return
    active.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}
