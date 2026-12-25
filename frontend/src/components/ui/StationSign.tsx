import type { CSSProperties, ReactNode } from 'react'
import { cut } from '../../lib/korean'
import { cx } from './cx'
import { Icon } from './Icon'

const INK = 'var(--color-ink)'
const color = (c: string) => ({ '--c': c }) as CSSProperties

/** 다음 갈 곳 이름판. `left`, `right`는 앞뒤 장소 이름. */
export function StationSign({ name, color: c = INK, left, right, id }: {
  name: string
  color?: string
  left?: string | null
  right?: string | null
  id?: string
}) {
  return (
    <div style={color(c)}>
      <div className="relative flex min-h-15.5 items-center justify-center px-7">
        <i aria-hidden="true" className="absolute inset-x-0 top-1/2 -mt-2 h-4 bg-(--c)" />
        <h2 id={id} className="relative flex min-h-13.5 max-w-full items-center justify-center rounded-full border-[5px] border-(--c) bg-paper px-6 py-2 text-center text-22 leading-tight font-bold">
          {name}
        </h2>
      </div>
      <div className="mt-1 flex justify-between gap-4 text-14 text-ink-2">
        <span className="flex min-w-0 items-center gap-1">{left && <><Icon name="back" size={16} /><span className="sr-only">앞 장소 </span>{cut(left, 10)}</>}</span>
        <span className="flex min-w-0 items-center gap-1">{right && <><span className="sr-only">다음 장소 </span>{cut(right, 10)}<Icon name="right" size={16} /></>}</span>
      </div>
    </div>
  )
}

const END = 'relative grid min-h-10 min-w-14.5 shrink-0 place-items-center rounded-full bg-ink px-3 font-bold text-white shadow-[0_0_0_4px_var(--color-paper)] narrow:min-w-13 narrow:px-2 narrow:text-14'

/** 로그인 이름판. `moving`이면 선 위로 열차(흰 점)가 지나간다. 꾸밈이라 제목은 따로 준다. */
export function DuoSign({ left, right, title, moving }: { left: ReactNode; right: ReactNode; title: string; moving?: boolean }) {
  return (
    <div aria-hidden="true" className="relative">
      <div className="relative flex min-h-19 items-center justify-between gap-3.5">
        <i className="absolute inset-x-0 top-1/2 -mt-2 h-4 bg-ink" />
        <span className={END}>{left}</span>
        <span className="relative flex min-h-16.5 items-center rounded-full border-[6px] border-ink bg-paper px-4.5 py-1.5 text-20 leading-tight font-bold narrow:px-3.5">{title}</span>
        <span className={END}>{right}</span>
        {moving && <i className="absolute top-1/2 -mt-[5px] size-2.5 animate-train rounded-full bg-white motion-reduce:left-1/2" />}
      </div>
    </div>
  )
}

/** 정산 이름판: 왼쪽이 보내고 오른쪽이 받는다. `amount`는 "20,821원"처럼 만든 글. */
export function PaySign({ from, to, amount }: { from: string; to: string; amount: string }) {
  const long = [...amount].length > 11
  const end = 'min-w-11.5 flex-[0_1_auto] truncate rounded-full bg-ink px-3 text-center leading-10 font-bold text-white'
  return (
    <div role="img" aria-label={`${from}에서 ${to}에게 ${amount}`} className="flex min-h-15.5 items-center">
      <span className={cx(end, 'mr-1')}>{cut(from, 5)}</span>
      <i className="h-4 min-w-2 flex-1 bg-ink" />
      <span
        className={cx(
          '-mx-0.5 flex min-h-13.5 shrink-0 items-center rounded-full border-[5px] border-ink bg-paper font-bold narrow:min-h-11.5 narrow:border-4 narrow:px-2.5 narrow:text-16',
          long ? 'px-3 py-1.5 text-[17px]' : 'px-6 py-2 text-20 narrow:py-1.5',
        )}
      >
        {amount}
      </span>
      <i className="h-4 min-w-2 flex-1 bg-ink" />
      <i className="mr-[5px] -ml-px h-8.5 w-4.5 shrink-0 bg-ink [clip-path:polygon(0_0,100%_50%,0_100%)]" />
      <span className={end}>{cut(to, 5)}</span>
    </div>
  )
}
