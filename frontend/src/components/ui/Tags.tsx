import type { CSSProperties } from 'react'
import { cut } from '../../lib/korean'
import { cx } from './cx'

/** 사람 이름표. `name`이 없으면 "같이". */
export function PersonTag({ name, me }: { name?: string | null; me?: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex min-h-6 shrink-0 items-center justify-center rounded-full border-[1.5px] px-2.5 text-13 leading-none whitespace-nowrap',
        !name ? 'border-dashed border-field text-ink-2' : me ? 'border-ink bg-ink font-bold text-white' : 'border-ink bg-paper font-bold',
      )}
    >
      {name ? cut(name, 6) : '같이'}
    </span>
  )
}

/** 며칠째 번호 동그라미. `no`는 1부터, `color`는 `dayColor(no - 1)` */
export function DayNo({ no, color }: { no: number; color: string }) {
  return (
    <i className="grid size-7 shrink-0 place-items-center rounded-full bg-(--c) text-15 leading-none font-bold text-white not-italic" style={{ '--c': color } as CSSProperties}>
      {no}
    </i>
  )
}
