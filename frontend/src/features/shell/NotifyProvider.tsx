import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SheetStackContext } from '../../components/ui/overlay'
import { Toast } from '../../components/ui/Toast'
import { useAuth } from '../../context/AuthContext'
import { NotifyContext, type Notice, type Notify } from '../../hooks/useNotify'
import { useUndo } from '../../hooks/useUndo'
import { cut } from '../../lib/korean'
import { lockReason } from '../../lib/lockReason'
import { undoKey, undoStore } from '../../lib/undoStore'

interface Shown extends Notice {
  id: number
  /** 지우기 알림이면 지운 것의 key. 앞이 가장 최근 */
  keys?: string[]
  /** 지우기 알림에 덧붙인 문장 */
  extra?: string
}

const LONG_MS = 6_500
const SHORT_MS = 3_500
const UNDO_FAILED = '되돌리지 못했어요. 다시 해 주세요.'

export function NotifyProvider({ children }: { children: ReactNode }) {
  const { canEdit, online, expired, isViewer } = useAuth()
  const { remove: removeItem, undo: undoItem } = useUndo()
  const [notice, setNotice] = useState<Shown | null>(null)
  const [note, setNote] = useState<{ id: number; text: string } | null>(null)
  const [held, setHeld] = useState<{ id: number; text: string } | null>(null)
  const [stack, setStack] = useState<readonly string[]>([])
  const counter = useRef(0)
  const sheets = useRef(0)
  useEffect(() => {
    sheets.current = stack.length
    // 시트를 닫거나 열어 둔 채로 앱을 벗어나면 `inert`가 남지 않게 여기서 함께 관리한다.
    const root = document.getElementById('root')
    if (root) root.inert = expired || stack.length > 0
  }, [stack, expired])
  useEffect(
    () => () => {
      const root = document.getElementById('root')
      if (root) root.inert = false
    },
    [],
  )

  const register = useCallback((id: string) => {
    setStack((s) => [...s, id])
    return () => setStack((s) => s.filter((x) => x !== id))
  }, [])

  const put = useCallback((next: Omit<Shown, 'id'>) => {
    counter.current += 1
    setNotice({ ...next, id: counter.current })
  }, [])

  const say = useCallback(
    (text: string) => {
      if (sheets.current > 0) {
        counter.current += 1
        setNote({ id: counter.current, text })
      } else put({ text })
    },
    [put],
  )

  const hold = useCallback((text: string) => {
    counter.current += 1
    const id = counter.current
    setHeld({ id, text })
    return () => setHeld((h) => (h?.id === id ? null : h))
  }, [])

  const show = useCallback(
    (next: Notice) => {
      if (!next.undo && !next.action) say(next.text)
      else put(next)
    },
    [put, say],
  )

  const clearUndo = useCallback(() => {
    setNotice((n) => (n?.undo || n?.keys ? null : n))
  }, [])

  const remove = useCallback<Notify['remove']>(
    async (kind, id, name, note) => {
      if (!canEdit) {
        say(lockReason(online, canEdit, isViewer))
        return false
      }
      // 지우기가 아닌 앞의 되돌리기는 거둔다.
      setNotice((n) => (n?.keys ? n : null))
      const result = await removeItem(kind, id, name)
      if (!result.ok) {
        say(result.message)
        return false
      }
      const key = undoKey(kind, id)
      counter.current += 1
      const nextId = counter.current
      setNotice((n) => {
        const keys = [key, ...(n?.keys ?? []).filter((k) => k !== key)]
        const extra = note ?? n?.extra
        const text = keys.length > 1 ? `${keys.length}개 지웠어요` : `${cut(name)}, 지웠어요`
        return { id: nextId, keys, extra, text: extra ? `${text}. ${extra}` : text }
      })
      return true
    },
    [canEdit, online, isViewer, removeItem, say],
  )

  const runUndo = useCallback(async (taken: Shown) => {
    // 되돌리는 순간 끊겨 있으면 까닭을 보이고 단추를 남긴다.
    if (!canEdit) return put({ ...taken, text: lockReason(online, canEdit, isViewer) })
    setNotice(null)
    if (taken.keys) {
      // 최근 것부터 차례로(일정의 원래 자리).
      for (let i = 0; i < taken.keys.length; i += 1) {
        const result = await undoItem(taken.keys[i])
        if (!result.ok) {
          const rest = taken.keys.slice(i).filter((k) => undoStore.list().some((e) => e.key === k))
          put(rest.length ? { keys: rest, text: UNDO_FAILED } : { text: result.message })
          return
        }
      }
      return
    }
    let ok = false
    try {
      ok = (await taken.undo?.()) !== false
    } catch {
      ok = false
    }
    if (!ok) put({ ...taken, text: UNDO_FAILED })
  }, [canEdit, online, isViewer, put, undoItem])

  const visible = stack.length === 0 && !expired
  useEffect(() => {
    if (!notice || !visible) return
    const long = notice.undo || notice.action || notice.keys
    const timer = setTimeout(() => setNotice((n) => (n?.id === notice.id ? null : n)), long || notice.text.length > 40 ? LONG_MS : SHORT_MS)
    return () => clearTimeout(timer)
  }, [notice, visible])
  useEffect(() => {
    if (!note) return
    // 긴 안내는 읽을 시간을 더 준다.
    const timer = setTimeout(() => setNote(null), note.text.length > 40 ? LONG_MS : SHORT_MS)
    return () => clearTimeout(timer)
  }, [note])

  // 아이폰은 글쇠판이 올라와도 화면 높이를 줄이지 않는다. 시트 높이를 보이는 높이에 맞춘다(10장).
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const fit = () => {
      const up = vv.scale < 1.01 && window.innerHeight - vv.height > 120
      if (up) document.documentElement.style.setProperty('--vvh', `${vv.height}px`)
      else document.documentElement.style.removeProperty('--vvh')
    }
    vv.addEventListener('resize', fit)
    return () => vv.removeEventListener('resize', fit)
  }, [])

  const api = useMemo<Notify>(() => ({ say, hold, show, remove, clearUndo }), [say, hold, show, remove, clearUndo])
  const sheetStack = useMemo(() => ({ stack, register, covered: expired, note: note?.text ?? held?.text ?? null }), [stack, register, expired, note, held])

  return (
    <NotifyContext value={api}>
      <SheetStackContext value={sheetStack}>
        {children}
        <Toast
          // 시트 안에서 알린 말("저장했어요")은 시트가 닫히면 여기로 이어진다.
          text={visible ? (notice?.text ?? note?.text ?? held?.text ?? null) : null}
          actions={[
            ...(notice?.action ? [{ label: notice.action.label, onClick: () => { setNotice(null); notice.action?.onClick() } }] : []),
            ...(notice && (notice.undo || notice.keys) ? [{ label: '되돌리기', onClick: () => void runUndo(notice) }] : []),
          ]}
        />
      </SheetStackContext>
    </NotifyContext>
  )
}
