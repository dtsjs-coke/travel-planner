import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { placeAbove, type Span } from './toastPlace'

/** 나타나거나 자리를 옮긴 직후의 누름은 받지 않는다(원래 누르려던 것은 알림이 아니다). */
const GUARD_MS = 500

/** 이보다 높이 올라가야 하면 굴리는 화면 안의 것은 덮는다(꽉 찬 목록에서 화면 위쪽까지 튀었다). */
const MAX_LIFT = 160

/** 눌리는 것들의 화면 자리. 굴려서 비킬 수 있는 목록 안의 것은 빼되, `data-toast-avoid`는 늘 센다. */
function obstacles(own: Element): Span[] {
  const found: Span[] = []
  for (const el of document.querySelectorAll('button, a[href], input, textarea, select, [data-toast-avoid]')) {
    if (own.contains(el) || el.closest('[inert]')) continue
    let { top, bottom, left, right } = el.getBoundingClientRect()
    if (!(right > left && bottom > top) || getComputedStyle(el).visibility === 'hidden') continue
    const keep = !!el.closest('[data-toast-avoid]')
    let scrolls = false
    let soft = false
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const clip = p.getBoundingClientRect()
      top = Math.max(top, clip.top)
      bottom = Math.min(bottom, clip.bottom)
      left = Math.max(left, clip.left)
      right = Math.min(right, clip.right)
      if (/auto|scroll/.test(style.overflowY)) {
        soft = true
        if (p.scrollHeight > p.clientHeight + 1) scrolls = true
      }
    }
    if ((keep || !scrolls) && right > left && bottom > top) found.push({ top, bottom, left, right, card: keep, soft: soft && !keep })
  }
  return found
}

/** 화면 아래 알림. 띄우고 거두는 일은 `useNotify`가 한다. 아래에 붙은 카드와 단추는 덮지 않고 그 위로 올라간다. */
export function Toast({ text, actions }: { text: string | null; actions?: { label: string; onClick: () => void }[] }) {
  const host = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [bottom, setBottom] = useState(0)
  const since = useRef(0)

  useLayoutEffect(() => {
    if (text === null) return
    since.current = performance.now()
    let at = -1
    let frame = 0
    const measure = () => {
      frame = 0
      const el = box.current
      if (!el || !host.current) return
      const { left, right, height } = el.getBoundingClientRect()
      const nav = document.querySelector('nav[aria-label="여행 메뉴"]')?.getBoundingClientRect()
      const gap = window.innerWidth >= 768 ? 20 : 8
      const fallback = nav && nav.top > window.innerHeight / 2 ? window.innerHeight - nav.top + 8 : gap
      const size = { height, left, right }
      const all = obstacles(host.current)
      const place = (list: Span[], orElse: () => number) => placeAbove(size, list, window.innerHeight, gap, orElse)
      // 다 비킬 자리가 없거나 너무 높으면 아래에 붙은 단추와 카드만, 그것도 없으면 카드만이라도 비킨다.
      const fixed = () => place(all.filter((s) => !s.soft), () => place(all.filter((s) => s.card), () => fallback))
      const clear = place(all, fixed)
      const low = fixed()
      const next = clear > low + MAX_LIFT ? low : clear
      if (at >= 0 && next !== at) since.current = performance.now()
      at = next
      setBottom(next)
    }
    const later = () => {
      frame ||= requestAnimationFrame(measure)
    }
    measure()
    // 알림이 떠 있는 동안 카드가 열리거나 화면이 바뀌면 다시 잰다.
    const watch = new MutationObserver((list) => {
      if (list.some((m) => !host.current?.contains(m.target))) later()
    })
    watch.observe(document.body, { subtree: true, childList: true, attributes: true })
    window.addEventListener('resize', later)
    document.addEventListener('scroll', later, true)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      window.removeEventListener('resize', later)
      document.removeEventListener('scroll', later, true)
    }
  }, [text])

  // 글이 바뀔 때 화면 낭독기가 읽도록 `role="status"` 상자는 늘 둔다.
  return createPortal(
    <div ref={host} role="status" className="pointer-events-none fixed inset-x-2.5 z-60 flex justify-center" style={{ bottom }}>
      {text && (
        <div ref={box} className="pointer-events-auto flex min-h-14 w-full max-w-120 items-center gap-1.5 rounded-ctl bg-ink py-1.5 pr-1.5 pl-4 text-white shadow-toast">
          <p className="min-w-0 flex-1 text-15">{text}</p>
          {actions?.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => performance.now() - since.current >= GUARD_MS && a.onClick()}
              className="min-h-11 shrink-0 rounded-lg bg-paper px-3.5 text-14 font-bold text-ink focus-visible:outline-white!"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  )
}
