import { useEffect, useEffectEvent, useRef } from 'react'
import type { ItineraryItem } from '../../types/models'
import { pinLabel } from './stops'

function scrollParent(list: HTMLElement) {
  for (let el = list.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
  return document.documentElement
}

/** 누른 채 잠시 멈춰야 이동을 시작한다. 먼저 움직인 손가락은 기본 스크롤에 맡긴다. */
export function useStopDrag(items: ItineraryItem[], enabled: boolean, move: (from: number, to: number) => void) {
  const ref = useRef<HTMLOListElement>(null)
  const drop = useEffectEvent(move)
  const order = items.map((i) => pinLabel(i) ? -i.id : i.id).join(',')
  useEffect(() => {
    const list = ref.current
    if (!list || !enabled) return
    const ids = order.split(',').map(Number)
    if (ids.filter((id) => id > 0).length < 2) return
    const controller = new AbortController()
    const { signal } = controller
    let cancel: (() => void) | undefined
    let ignoreUntil = 0
    const start = (target: EventTarget | null, x: number, y: number, touch: boolean) => {
      cancel?.()
      ignoreUntil = 0
      if (!(target instanceof Element) || target.closest('[data-move]')) return
      const row = target.closest<HTMLElement>('li[data-stop]')
      if (!row) return
      const from = ids.indexOf(Number(row.dataset.stop))
      if (from < 0) return
      const rows = Array.from(list.querySelectorAll<HTMLElement>('li[data-stop]'))
      const parent = scrollParent(list)
      const gesture = new AbortController()
      const opts = { signal: gesture.signal }
      let active = false
      let finger = y
      let to = from
      let frame = 0
      const initialScroll = parent.scrollTop
      const draw = () => {
        const bounds = parent.getBoundingClientRect()
        const top = Math.max(0, bounds.top)
        const bottom = Math.min(window.innerHeight, bounds.bottom)
        const edge = Math.min(44, (bottom - top) / 4)
        const speed = Math.min(0, finger - top - edge) + Math.max(0, finger - bottom + edge)
        if (speed) parent.scrollTop += Math.max(-12, Math.min(12, speed / 3))
        row.style.transform = `translateY(${finger - y + parent.scrollTop - initialScroll}px)`
        let dest = from
        rows.forEach((other, i) => {
          if (i === from || ids[i] < 0) return
          const box = other.getBoundingClientRect()
          const middle = box.top + box.height / 2
          if (i < from && finger <= middle) dest = Math.min(dest, i)
          if (i > from && finger >= middle) dest = Math.max(dest, i)
        })
        if (dest === to) return
        delete rows[to].dataset.drop
        to = dest
        if (to !== from) rows[to].dataset.drop = to > from ? 'after' : 'before'
      }
      const tick = () => {
        draw()
        frame = requestAnimationFrame(tick)
      }
      const hold = window.setTimeout(() => {
        active = true
        row.dataset.dragging = 'true'
        tick()
      }, 360)
      const finish = (commit: boolean) => {
        gesture.abort()
        cancel = undefined
        clearTimeout(hold)
        cancelAnimationFrame(frame)
        if (!active) return
        if (commit) draw()
        ignoreUntil = performance.now() + 500
        row.style.transform = ''
        delete row.dataset.dragging
        delete rows[to].dataset.drop
        if (commit && from !== to) drop(from, to)
      }
      const abort = () => finish(false)
      cancel = abort
      const track = (nextX: number, nextY: number) => {
        if (!active && Math.hypot(nextX - x, nextY - y) > 8) return abort()
        finger = nextY
      }
      window.addEventListener('blur', abort, opts)
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape') abort() }, opts)
      if (touch) {
        list.addEventListener('touchmove', (e) => {
          if (e.touches.length !== 1 || !e.cancelable) return abort()
          if (active) e.preventDefault()
          track(e.touches[0].clientX, e.touches[0].clientY)
        }, { ...opts, passive: false })
        list.addEventListener('touchend', (e) => {
          if (active && e.cancelable) e.preventDefault()
          finish(true)
        }, { ...opts, passive: false })
        list.addEventListener('touchcancel', abort, opts)
      } else {
        window.addEventListener('mousemove', (e) => track(e.clientX, e.clientY), opts)
        window.addEventListener('mouseup', () => finish(true), opts)
      }
    }
    list.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return cancel?.()
      start(e.target, e.touches[0].clientX, e.touches[0].clientY, true)
    }, { signal, passive: true })
    list.addEventListener('mousedown', (e) => {
      if (e.button === 0) start(e.target, e.clientX, e.clientY, false)
    }, { signal })
    list.addEventListener('contextmenu', (e) => { if (cancel) e.preventDefault() }, { signal })
    list.addEventListener('click', (e) => {
      if (performance.now() < ignoreUntil && e.detail) {
        e.preventDefault()
        e.stopPropagation()
      }
    }, { signal, capture: true })
    return () => {
      cancel?.()
      controller.abort()
    }
  }, [enabled, order])
  return ref
}
