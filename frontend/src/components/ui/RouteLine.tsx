import { useEffect, useRef, type CSSProperties } from 'react'
import { longDate, monthDay, parseDate, weekday } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { localDate } from '../../lib/travelCalc'
import { cx } from './cx'

interface Props {
  /** 날짜 순서. `count`는 그날 장소 수(화면 낭독기가 읽는다) */
  days: readonly { date: string; count?: number }[]
  /** 고른 날(0부터). -1은 "전체", null은 고른 것 없음 */
  selected: number | null
  onSelect: (index: number) => void
  /** "전체"에서 목록이 지금 보고 있는 날(0부터) */
  viewing?: number
  /** 맨 앞의 "전체" 알약(하루짜리면 안 나온다) */
  showAll?: boolean
  className?: string
}

const BUTTON = 'group relative flex min-h-17 w-full flex-col items-center gap-[3px] rounded-ctl pt-1.5 pb-1 text-13 leading-tight whitespace-nowrap focus-visible:-outline-offset-2'
const LABEL = 'text-ink-2 group-aria-pressed:font-bold group-aria-pressed:text-ink group-aria-pressed:underline group-aria-pressed:decoration-2 group-aria-pressed:underline-offset-4'

/** 날짜를 역으로 이은 노선. 고르기와 오늘 표시를 겸한다. */
export function RouteLine({ days, selected, viewing, onSelect, showAll, className }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const today = localDate()

  // 고른 날이 화면 밖이면 가운데로 민다. 화면 전체는 움직이지 않는다.
  useEffect(() => {
    const box = scroller.current
    const button = box?.querySelector<HTMLElement>('[aria-current]') ?? box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!box || !button) return
    const b = button.getBoundingClientRect()
    const o = box.getBoundingClientRect()
    if (b.left < o.left || b.right > o.right) box.scrollLeft += b.left - o.left - (o.width - b.width) / 2
  }, [selected, viewing, days.length])

  return (
    <div ref={scroller} role="group" aria-label="날짜 고르기" className={cx('shrink-0 overflow-x-auto px-3 [scrollbar-width:none] md:pt-2', className)}>
      <ol className="flex min-w-full">
        {showAll && days.length > 1 && (
          <li className="flex-[0_0_56px]">
            <button type="button" aria-pressed={selected === -1} aria-label="전체 날짜" onClick={() => onSelect(-1)} className={BUTTON}>
              <i className="grid h-8.5 w-11.5 place-items-center rounded-full border-2 border-field bg-paper text-13 font-bold not-italic group-aria-pressed:border-ink group-aria-pressed:bg-ink group-aria-pressed:text-white">
                전체
              </i>
              <span className="invisible">모두</span>
            </button>
          </li>
        )}
        {days.map((day, i) => {
          const isToday = day.date === today
          const full = i === 0 || parseDate(day.date).getDate() === 1
          const label = isToday ? '오늘' : `${full ? monthDay(day.date) : parseDate(day.date).getDate()} ${weekday(day.date)}`
          return (
            <li key={day.date} className="relative flex-[1_0_46px]" style={{ '--c': dayColor(i) } as CSSProperties}>
              {days.length > 1 && (
                <i
                  aria-hidden="true"
                  className={cx('absolute top-[19px] h-2 bg-(--c)', i === 0 ? 'left-1/2' : 'left-0', i === days.length - 1 ? 'right-1/2' : 'right-0')}
                />
              )}
              <button
                type="button"
                aria-pressed={selected === i}
                aria-current={viewing === i ? 'date' : undefined}
                aria-label={`${i + 1}일차, ${longDate(day.date)}${isToday ? ', 오늘' : ''}${day.count === undefined ? '' : `, 장소 ${day.count}곳`}`}
                onClick={() => onSelect(i)}
                className={BUTTON}
              >
                <i className="grid size-8.5 place-items-center rounded-full border-4 border-(--c) bg-paper text-15 font-bold text-ink not-italic group-aria-pressed:bg-(--c) group-aria-pressed:text-white">
                  {i + 1}
                </i>
                <span className={cx(LABEL, (isToday || viewing === i) && 'font-bold text-ink', viewing === i && 'underline decoration-2 underline-offset-4')}>{label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** 지난 여행 줄의 작은 노선 띠. 꾸밈이다. */
export function MiniRoute({ days }: { days: number }) {
  return (
    <span aria-hidden="true" className={cx('mt-1.5 flex', days <= 16 && 'gap-0.5')}>
      {Array.from({ length: days }, (_, i) => (
        <i
          key={i}
          className="h-1.5 min-w-0 flex-[0_1_18px] bg-(--c) first:rounded-l-[3px] last:rounded-r-[3px]"
          style={{ '--c': dayColor(i) } as CSSProperties}
        />
      ))}
    </span>
  )
}
