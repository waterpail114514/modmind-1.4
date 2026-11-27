import { useEffect, useState } from 'react'
import { readSurfaceAiSelection, type SurfaceAiSelection } from '../../shared/aiSelection'

export function useSurfaceAiSelection(surface: string): [SurfaceAiSelection | undefined, (value: SurfaceAiSelection | undefined) => void] {
  const key = `modmind-ai-selection:${surface}`
  const [selection, setSelection] = useState(() => { try { return readSurfaceAiSelection(localStorage.getItem(key)) } catch { return undefined } })
  useEffect(() => {
    const reset = (): void => { setSelection(undefined); try { localStorage.removeItem(key) } catch { /* In-memory reset remains available. */ } }
    window.addEventListener('modmind-ai-defaults-applied', reset)
    return () => window.removeEventListener('modmind-ai-defaults-applied', reset)
  }, [key])
  return [selection, value => {
    setSelection(value)
    try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key) } catch { /* The selection still works for this window. */ }
  }]
}

export function resetSurfaceAiSelections(): void {
  try { Object.keys(localStorage).filter(key => key.startsWith('modmind-ai-selection:')).forEach(key => localStorage.removeItem(key)) } catch { /* Notify mounted surfaces as well. */ }
  window.dispatchEvent(new Event('modmind-ai-defaults-applied'))
}
