import { use, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { guardBack } from '../../lib/backGuard'
import { Button, IconButton } from './Button'
import { cx } from './cx'
import { SheetCloseContext, SheetStackContext } from './overlay'

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// 보기에서 수정으로 교체되면 '수정' 단추도 사라진다. 이때는 보기를 열었던 줄로 돌아간다.
const returnFocus = new WeakMap<HTMLElement, () => void>()

function rememberOpener() {
  const opener = document.activeElement as HTMLElement | null
  const parent = opener?.closest<HTMLElement>('[aria-modal="true"]')
  const fallback = parent && returnFocus.get(parent)
  return () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    else fallback?.()
  }
}

export interface SheetProps {
  title: ReactNode
  /** 제목 아래 14px */
  sub?: ReactNode
  children: ReactNode
  /** 아래에 붙는 단추들. 너비를 똑같이 나눈다 */
  footer?: ReactNode
  /** 주면 `<form>`이 되고 엔터로 부른다. 저장 단추는 `type="submit"` */
  onSubmit?: () => void
  /** `SheetHost` 밖에서 쓸 때만 필요하다 */
  onClose?: () => void
  /**
   * 저장하지 않은 것이 있으면 true. 닫기, 바깥 누르기, Esc, 뒤로 가기에서 저장할지 묻는다.
   * "저장"은 `onSubmit`을 부르므로, 저장한 뒤 닫는 일은 `onSubmit`이 한다.
   */
  unsaved?: boolean
  /** 저장할 것은 아니지만 적던 것이 있으면 true(찾기, 번역). 바깥을 눌러도 닫지 않는다 */
  dirty?: boolean
  /** 확인창: 폭 360, 화면 가운데, `alertdialog` */
  ask?: boolean
  /** 화면을 가득 채운다(상대에게 크게 보여 주기) */
  full?: boolean
  /** 확인창의 안전한 단추처럼 처음 초점을 줄 곳. 안 주면 첫 입력 칸, 그것도 없으면 시트 */
  initialFocus?: RefObject<HTMLElement | null>
}

/**
 * 아래에서 올라오는 시트(PC는 가운데). 초점 가두기, Esc, 바깥 누르기, 뒤 화면 `inert`,
 * 닫은 뒤 연 단추로 초점 돌리기를 한다.
 */
export function Sheet({ title, sub, children, footer, onSubmit, onClose, unsaved, dirty, ask, full, initialFocus }: SheetProps) {
  const stack = use(SheetStackContext)
  const hostClose = use(SheetCloseContext)
  if (!stack) throw new Error('Sheet must be inside NotifyProvider')
  const id = useId()
  const leave = onClose ?? hostClose ?? (() => {})
  const [asking, setAsking] = useState(false)
  // 묻는 사이에 저장할 것이 없어지면 거둔다.
  if (asking && !unsaved) setAsking(false)
  const close = () => (unsaved ? setAsking(true) : leave())
  const panel = useRef<HTMLElement>(null)
  const [focusOpener] = useState(rememberOpener)
  const restore = useRef<number | null>(null)
  const { register } = stack

  useLayoutEffect(() => {
    if (panel.current) returnFocus.set(panel.current, focusOpener)
    return register(id)
  }, [register, id, focusOpener])
  // 로그인 화면이 덮은 동안에는 어느 시트도 맨 위가 아니다(`inert`, Esc와 Tab을 받지 않는다).
  const isTop = !stack.covered && stack.stack.at(-1) === id

  // 맨 위가 된 뒤에 옮긴다. 그 전에는 `inert`라 초점이 들어가지 않는다.
  useEffect(() => {
    const el = panel.current
    if (!isTop || !el || el.contains(document.activeElement)) return
    const target =
      initialFocus?.current ??
      el.querySelector<HTMLElement>('[data-autofocus], [data-sheet-body] input:not([type="date"]):not([type="time"]), [data-sheet-body] textarea') ??
      el
    target.focus({ preventScroll: true })
  }, [isTop, initialFocus])

  useEffect(() => {
    // 개발 모드에서 효과가 두 번 돌 때 앞의 되돌리기를 거둔다.
    if (restore.current !== null) clearTimeout(restore.current)
    return () => {
      // 아래 시트의 `inert`가 풀린 뒤에 돌려준다.
      restore.current = window.setTimeout(focusOpener)
    }
  }, [focusOpener])

  const latest = useRef({ close, isTop, onSubmit })
  useEffect(() => {
    latest.current = { close, isTop, onSubmit }
  })
  const holding = !!unsaved && isTop
  useEffect(() => (holding ? guardBack(() => setAsking(true)) : undefined), [holding])
  // 새로 고침이나 탭 닫기는 브라우저가 묻는다.
  useEffect(() => {
    if (!unsaved) return
    const stay = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [unsaved])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = panel.current
      if (!latest.current.isTop || !el || e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.preventDefault()
        latest.current.close()
      } else if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null)
        const first = items[0]
        const last = items.at(-1)
        const at = document.activeElement
        if (!first || !last) e.preventDefault()
        else if (e.shiftKey && (at === first || at === el || !el.contains(at))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (at === last || !el.contains(at))) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const Panel = onSubmit ? 'form' : 'div'
  const submit = onSubmit
    ? (e: FormEvent) => {
        e.preventDefault()
        e.stopPropagation()
        onSubmit()
      }
    : undefined

  const sheet = createPortal(
    <div
      inert={!isTop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !dirty) {
          e.preventDefault()
          // 같은 누름이 방금 뜬 창의 단추까지 누르지 않게 한 박자 늦춘다.
          if (unsaved) setTimeout(close)
          else close()
        }
      }}
      className={cx('fixed inset-x-0 top-0 z-50 flex h-(--vvh,100dvh) justify-center bg-[rgb(20_24_29/0.5)] md:items-center md:p-5', ask ? 'items-center px-5' : 'items-end')}
    >
      <Panel
        ref={panel as RefObject<HTMLDivElement & HTMLFormElement>}
        role={ask ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        noValidate={onSubmit ? true : undefined}
        onSubmit={submit}
        className={cx(
          'flex w-full animate-sheet flex-col bg-paper shadow-sheet outline-none! md:rounded-sheet',
          ask ? 'max-h-full max-w-90 rounded-sheet' : full ? 'h-full max-w-200' : 'max-h-[94%] max-w-140 rounded-t-sheet md:max-h-full',
        )}
      >
        <div className="flex shrink-0 items-start gap-2 pt-3 pr-2.5 pb-2 pl-5">
          <div className="min-w-0 flex-1 pt-1.75">
            <h2 id={`${id}-title`} className="text-22 font-bold">{title}</h2>
            {sub && <div className="text-14 text-ink-2">{sub}</div>}
          </div>
          <IconButton icon="close" label="닫기" onClick={close} />
        </div>
        {isTop && stack.note && (
          <p role="status" className="mx-5 mb-1.5 shrink-0 rounded-ctl bg-ink px-3 py-2.5 text-14 text-white">
            {stack.note}
          </p>
        )}
        <div data-sheet-body className="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain px-5 pt-1 pb-5">
          {children}
        </div>
        {footer && (
          <div className="flex shrink-0 gap-2 border-t border-line px-5 pt-2.5 pb-[calc(16px+env(safe-area-inset-bottom))] *:min-w-max *:flex-[1_1_0]">
            {footer}
          </div>
        )}
      </Panel>
    </div>,
    document.body,
  )
  return (
    <>
      {sheet}
      {asking && (
        <AskSave
          onSave={() => {
            setAsking(false)
            // 초점을 돌려준 뒤에 부른다. 빈 칸이 있으면 `onSubmit`이 그 칸으로 초점을 옮긴다.
            setTimeout(() => setTimeout(() => latest.current.onSubmit?.()))
          }}
          onDiscard={leave}
          onStay={() => setAsking(false)}
        />
      )}
    </>
  )
}

/** 저장하지 않고 떠나려 할 때 묻는 창. 떠 있는 동안의 뒤로 가기는 "계속 적기"다. */
export function AskSave({ onSave, onDiscard, onStay }: { onSave: () => void; onDiscard: () => void; onStay: () => void }) {
  const covered = use(SheetStackContext)?.covered
  const stay = useRef(onStay)
  useEffect(() => {
    stay.current = onStay
  })
  useEffect(() => (covered ? undefined : guardBack(() => stay.current())), [covered])
  return (
    <Sheet ask title="저장할까요?" onClose={onStay}>
      <p>적은 내용을 아직 저장하지 않았어요.</p>
      <div className="mt-5 flex flex-col gap-2">
        <Button variant="primary" data-autofocus onClick={onSave}>저장</Button>
        <Button onClick={onDiscard}>저장 안 함</Button>
        <Button onClick={onStay}>계속 적기</Button>
      </div>
    </Sheet>
  )
}

/**
 * "지울까요?" 확인창. 처음 초점은 안전한 단추.
 * `danger`면 확인 단추가 빨강이고 휴지통 그림이 붙는다.
 */
export function ConfirmSheet({ title, children, confirmLabel, cancelLabel = '그대로 두기', onConfirm, onClose, danger, busy, locked }: {
  title: ReactNode
  children?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onClose?: () => void
  danger?: boolean
  busy?: boolean
  locked?: boolean
}) {
  const hostClose = use(SheetCloseContext)
  const safe = useRef<HTMLButtonElement>(null)
  const close = onClose ?? hostClose ?? (() => {})
  return (
    <Sheet
      ask
      title={title}
      onClose={close}
      initialFocus={safe}
      footer={
        <>
          <button ref={safe} type="button" onClick={close} className="min-h-12 rounded-ctl border-[1.5px] border-ink bg-paper px-4 py-2 font-bold">
            {cancelLabel}
          </button>
          <Button variant={danger ? 'danger' : 'primary'} icon={danger ? 'trash' : undefined} busy={busy} locked={locked} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Sheet>
  )
}
