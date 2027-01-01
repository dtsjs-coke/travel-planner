/**
 * 일정 줄. 왼쪽 68px이 노선 자리다.
 * `<StopList color><StopRow first .../><Leg icon="walk" shape="walk" text="걸어서 약 9분, 670m" /><StopRow last .../></StopList>`
 */
import type { CSSProperties, ReactNode, Ref } from 'react'
import { cut } from '../../lib/korean'
import type { IconName } from '../../lib/marks'
import type { LegShape } from '../../lib/travelText'
import { cx } from './cx'
import { Icon, Star } from './Icon'

export function StopList({ color, children, className, ref }: { color: string; children: ReactNode; className?: string; ref?: Ref<HTMLOListElement> }) {
  return (
    <ol ref={ref} className={cx('pt-1.5', className)} style={{ '--c': color } as CSSProperties}>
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
  /** 지도와 함께 볼 때: 줄은 지도에서 보기, 오른쪽 화살표가 자세히 보기다 */
  onDetail?: () => void
  /** 지금 지도가 보고 있는 줄 */
  current?: boolean
  /** 목록과 지도를 맞출 때 찾는 번호 */
  stopId?: number
  /** 순서 바꾸기의 화살표 단추들. 주면 줄은 눌리지 않는다 */
  moves?: ReactNode
}

export function StopRow({ id, no, name, sub, time, must, visited, next, first, last, onClick, onDetail, current, stopId, moves }: StopRowProps) {
  const inside = (
    <>
      <i
        aria-hidden="true"
        className={cx(
          'relative grid place-items-center justify-self-center rounded-full border-(--c) leading-none font-bold not-italic',
          next ? 'mt-[9px] size-10.5 border-[7px] text-[17px]' : 'mt-3.5 size-8 border-4 text-15',
          visited ? 'bg-(--c) text-white' : 'bg-paper',
          current && 'outline-2 outline-offset-2 outline-ink',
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
  const end = (
    <>
      {time && <span>{time}</span>}
      {must && <Star />}
    </>
  )
  return (
    <li id={id} data-stop={stopId} aria-current={current || undefined} className={cx(
      'relative select-none [-webkit-touch-callout:none]',
      'data-dragging:z-10 data-dragging:cursor-grabbing data-dragging:rounded-ctl data-dragging:bg-paper data-dragging:opacity-90 data-dragging:shadow-lg data-dragging:ring-2 data-dragging:ring-(--c)',
      'data-[drop=before]:shadow-[inset_0_4px_var(--c)] data-[drop=after]:shadow-[inset_0_-4px_var(--c)]',
      current && 'bg-ground shadow-[inset_4px_0_var(--color-ink)]',
    )}>
      {!(first && last) && (
        <i aria-hidden="true" className={cx('absolute left-[30px] w-2 bg-(--c)', first ? 'top-7.5' : 'top-0', last ? 'h-7.5' : 'bottom-0')} />
      )}
      {moves ? (
        <div className="relative grid min-h-15 grid-cols-[68px_minmax(0,1fr)_auto] items-start">
          {inside}
          <span className="flex gap-1.5 pt-2 pr-5">{moves}</span>
        </div>
      ) : (
        <div className="relative flex">
          <button type="button" onClick={onClick} className="grid min-h-15 min-w-0 flex-1 grid-cols-[68px_minmax(0,1fr)_auto] items-start text-left focus-visible:-outline-offset-3">
            {inside}
            <span className={cx('flex items-center gap-1.5 pt-3 font-bold whitespace-nowrap', onDetail ? 'pr-1' : 'pr-5')}>{end}</span>
          </button>
          {onDetail && (
            <button type="button" aria-label={`${name} 자세히`} onClick={onDetail} className="grid w-11 shrink-0 place-items-center text-ink-2 focus-visible:-outline-offset-3">
              <Icon name="right" size={20} />
            </button>
          )}
        </div>
      )}
    </li>
  )
}

const LINE: Record<LegShape, string> = {
  walk: 'left-[31px] border-l-[6px] border-dotted border-(--c)',
  dashed: 'left-[30px] w-2 bg-[repeating-linear-gradient(to_bottom,var(--c)_0_12px,transparent_12px_20px)]',
  solid: 'left-[30px] w-2 bg-(--c)',
}

function Line({ shape = 'solid' }: { shape?: LegShape }) {
  return <i aria-hidden="true" className={cx('absolute top-0 bottom-0', LINE[shape])} />
}

interface LegProps {
  shape?: LegShape
  icon?: IconName
  /** "걸어서 약 9분, 670m". 없으면 선만 그린다 */
  text?: string
  memo?: string
  /** 직접 고른 수단이면 진하게 */
  chosen?: boolean
  /** 주면 눌러서 자세히 본다. `label`은 화면 낭독기가 읽는 이름 */
  onClick?: () => void
  label?: string
}

/** 장소 사이의 이동. 걸으면 점선, 비행기와 배는 긴 점선. */
export function Leg({ shape, icon, text, memo, chosen, onClick, label }: LegProps) {
  const row = cx('relative flex w-full items-center gap-2 pr-4 pl-17 text-left text-13', chosen ? 'text-ink' : 'text-ink-2')
  const inside = text && (
    <>
      {icon && <Icon name={icon} size={20} className="shrink-0" />}
      <span className="min-w-0 flex-1 py-1 leading-snug">
        <span className={cx('block', chosen && 'font-bold')}>{text}</span>
        {memo && <span className="line-clamp-2 break-words">{memo}</span>}
      </span>
    </>
  )
  return (
    <li className="relative">
      <Line shape={shape} />
      {onClick ? (
        <button type="button" aria-label={label} onClick={onClick} className={cx(row, 'min-h-11 focus-visible:-outline-offset-3')}>
          {inside}
          <Icon name="right" size={16} className="shrink-0" />
        </button>
      ) : (
        <div className={cx(row, inside ? 'min-h-9' : 'min-h-6.5')}>{inside}</div>
      )}
    </li>
  )
}

/** 긴 글은 두 줄로 줄이고, 줄을 누르면 원문을 연다. */
export function MemoRow({ id, text, time, line, onClick }: { id?: string; text: string; time?: string | null; line?: boolean; onClick: () => void }) {
  return (
    <li id={id} className="relative py-1 pr-5 pl-17">
      {line && <Line />}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onClick}
        className="flex min-h-11 w-full items-center gap-2 rounded-ctl bg-ground px-3 py-2.5 text-left text-14 hover:bg-line"
      >
        <Icon name="note" size={20} className="shrink-0 self-start" />
        <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
          <span className="sr-only">메모 보기, </span>
          {time && <b>{time} </b>}
          {cut(text.trim().replace(/\s+/g, ' '), 80)}
        </span>
        <Icon name="right" size={16} className="shrink-0 text-ink-2" />
      </button>
    </li>
  )
}
