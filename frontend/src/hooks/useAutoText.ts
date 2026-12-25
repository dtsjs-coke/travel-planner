import { useCallback, useEffect, useRef, useState } from 'react'

export type AutoStatus = 'idle' | 'saving' | 'saved' | 'failed'

/**
 * 저절로 저장하는 글자 칸: 0.8초 쉬면 저장하고, 화면을 닫을 때 남은 것을 마저 저장한다.
 * `commit`은 성공하면 true(`(await save(...)).ok`). 저장 상태는 `<SaveState status onRetry={flush}/>`.
 */
export function useAutoText(initial: string, commit: (value: string) => Promise<boolean>, delay = 800) {
  const [text, setValue] = useState(initial)
  const [status, setStatus] = useState<AutoStatus>('idle')
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitRef = useRef(commit)
  useEffect(() => {
    commitRef.current = commit
  })

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    const value = pending.current
    if (value === null) return
    pending.current = null
    setStatus('saving')
    const ok = await commitRef.current(value)
    if (!ok) pending.current ??= value
    setStatus(ok ? 'saved' : 'failed')
  }, [])

  const setText = useCallback(
    (value: string) => {
      setValue(value)
      pending.current = value
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delay)
    },
    [delay, flush],
  )

  useEffect(() => () => void flush(), [flush])

  return { text, setText, status, flush }
}
