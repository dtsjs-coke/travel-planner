/**
 * 일정 줄. 왼쪽 68px이 노선 자리다.
 * `<StopList color><StopRow first .../><Leg walk>걸어서 약 9분, 670m</Leg><StopRow last .../></StopList>`
 */
import type { CSSProperties, ReactNode } from 'react'
import { cx } from './cx'
import { Star } from './Icon'

export function StopList({ color, children, className }: { color: string; children: ReactNode; className?: string }) {
  return (
    <ol className={cx('pt-1.5', className)} style={{ '--c': color } as CSSProperties}>
      {children}
    </ol>
  )
}

interface StopRowProps {
  /** 화면에서 이 줄을 찾을 때 */
  id?: string
  no: number
  name: string
  /** 분류, 메모. 두 줄까지 */
  sub?: ReactNode
  /** "14:00" 또는 "14:00~16:00". 없으면 자리를 비워 두지 않는다 */
  time?: string | null
  must?: boolean
  visited?: boolean
  /** 다음 갈 곳 */
  next?: boolean
  first?: boolean
  last?: boolean
  onClick?: () => void
  /** 순서 바꾸기의 화살표 단추들. 주면 줄은 눌리지 않는다 */
  moves?: ReactNode
}

export function StopRow({ id, no, name, sub, time, must, visited, next, first, last, onClick, moves }: StopRowProps) {
  const inside = (
    <>
      <i
        aria-hidden="true"
        className={cx(
          'relative grid place-items-center justify-self-center rounded-full border-(--c) leading-none font-bold not-italic',
          next ? 'mt-[9px] size-10.5 border-[7px] text-[17px]' : 'mt-3.5 size-8 border-4 text-15',
          visited ? 'bg-(--c) text-white' : 'bg-paper',
        )}
      >
        {no}
      </i>
      <span className="min-w-0 pt-3 pr-2 pb-2">
        <span className="sr-only">{`${no}번째${next ? ', 다음 갈 곳' : ''}, `}</span>
        <b className={cx('line-clamp-2 text-18', visited && 'font-normal text-ink-2')}>{name}</b>
        {(sub || visited) && (
          <small className="line-clamp-2 text-14 leading-snug">
            {visited && '다녀왔어요'}
            {visited && sub ? ', ' : ''}
            {sub}
          </small>
        )}
      </span>
    </>
  )
  return (
    <li id={id} className="relative">
      {!(first && last) && (
        <i aria-hidden="true" className={cx('absolute left-[30px] w-2 bg-(--c)', first ? 'top-7.5' : 'top-0', last ? 'h-7.5' : 'bottom-0')} />
      )}
      {moves ? (
        <div className="relative grid min-h-15 grid-cols-[68px_minmax(0,1fr)_auto] items-start">
          {inside}
          <span className="flex gap-1.5 pt-2 pr-5">{moves}</span>
        </div>
      ) : (
        <button type="button" onClick={onClick} className="relative grid min-h-15 w-full grid-cols-[68px_minmax(0,1fr)_auto] items-start text-left focus-visible:-outline-offset-3">
          {inside}
          <span className="flex items-center gap-1.5 pt-3 pr-5 font-bold whitespace-nowrap">
            {time && <span>{time}</span>}
            {must && <Star />}
          </span>
        </button>
      )}
    </li>
  )
}

/** 장소 사이. 걸을 거리면 점선. */
export function Leg({ walk, children }: { walk?: boolean; children?: ReactNode }) {
  return (
    <li className="relative min-h-6.5 py-[3px] pr-5 pl-17 text-13 text-ink-2">
      <i
        aria-hidden="true"
        className={cx('absolute top-0 bottom-0', walk ? 'left-[31px] border-l-[6px] border-dotted border-(--c)' : 'left-[30px] w-2 bg-(--c)')}
      />
      {children}
    </li>
  )
}
