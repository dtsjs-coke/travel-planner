import { useState } from 'react'
import { changedKeys, clashKeys, GONE, orGone, pick } from '../features/prep/edits'
import type { SaveResult } from './useSave'

/**
 * 저장 단추로 저장하는 고치기: 연 뒤에 바꾼 칸만 보내고, 같은 칸을 그사이 남이 바꿨으면 `clash`로 묻는다.
 * `read`는 서버의 지금 값(지워졌으면 비어 있다), `save`는 `useTripSave().save`.
 */
export function useEdits<T extends object>({ initial, clean = (form) => form, read, send, save }: {
  initial: T
  /** 견주고 보내기 전에 다듬기(앞뒤 빈칸) */
  clean?: (form: T) => T
  read: () => Promise<T | null | undefined>
  send: (patch: Partial<T>) => Promise<unknown>
  save: <R>(work: () => Promise<R>) => Promise<SaveResult<R>>
}) {
  const [start, setStart] = useState(initial)
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [clash, setClash] = useState<{ keys: (keyof T)[]; theirs: T } | null>(null)

  /** 저장했으면 되돌릴 때 보낼 앞의 값(바꾼 것이 없으면 빈 객체), 그사이 지워졌으면 `GONE`, 저장하지 못했으면 null */
  const submit = async (base = start): Promise<Partial<T> | typeof GONE | null> => {
    if (busy) return null
    const mine = clean(form)
    const keys = changedKeys(clean(base), mine)
    if (!keys.length) return {}
    setBusy(true)
    const done = await save(async () => {
      const latest = await read()
      if (!latest) return GONE
      const theirs = clean(latest)
      const clashed = clashKeys(clean(base), mine, theirs)
      return clashed.length ? { clashed, theirs } : orGone(send(pick(mine, keys)).then(() => null))
    })
    setBusy(false)
    if (!done.ok) return null
    setClash(null)
    if (done.value === GONE) return GONE
    if (done.value) {
      setClash({ keys: done.value.clashed, theirs: done.value.theirs })
      return null
    }
    setStart(mine)
    setForm(mine)
    return pick(clean(base), keys)
  }

  /** 겹친 칸의 기준을 남이 바꾼 값으로 옮긴다. `take`면 내 칸도 그 값으로 바꾼다. 돌려준 기준으로 `submit`을 부른다. */
  const settle = (take: boolean): T => {
    const theirs = pick(clash!.theirs, clash!.keys)
    const base = { ...start, ...theirs }
    setStart(base)
    setClash(null)
    if (take) setForm((f) => ({ ...f, ...theirs }))
    return base
  }

  return {
    form,
    set: (patch: Partial<T>) => setForm((f) => ({ ...f, ...patch })),
    unsaved: changedKeys(clean(start), clean(form)).length > 0,
    busy,
    clash,
    submit,
    settle,
    /** 적던 것을 버린다 */
    reset: () => {
      setForm(start)
      setClash(null)
    },
  }
}
