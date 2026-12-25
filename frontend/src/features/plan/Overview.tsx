/** 한눈에 보기: 날마다 한 줄. "꼭 갈 곳만"으로 거른다. */
import { Fragment, type CSSProperties } from 'react'
import { Chip } from '../../components/ui/Chip'
import { Star } from '../../components/ui/Icon'
import { cx } from '../../components/ui/cx'
import { longDate } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { useTrip, useTripState } from '../shell/tripContext'
import { byPosition } from './stops'

export function Overview() {
  const { days, setDayIndex } = useTrip()
  const [mustOnly, setMustOnly] = useTripState('plan.mustOnly', false)
  const all = days.flatMap((d) => d.items)
  const musts = all.filter((i) => i.is_must_visit).length
  const only = mustOnly && musts > 0

  return (
    <>
      <div className="flex items-center gap-2 px-5 pt-3 pb-1">
        <h2 className="min-w-0 flex-1 text-18 font-bold">
          한눈에 보기
          <small className="ml-2 text-14 font-normal text-ink-2">{only ? `꼭 갈 곳 ${musts}곳` : `${all.length}곳`}</small>
        </h2>
        {musts > 0 && (
          <Chip kind="toggle" pressed={only} onClick={() => setMustOnly(!only)}>
            <Star size={18} label={null} />
            꼭 갈 곳만
          </Chip>
        )}
      </div>
      <ol className="pb-3">
        {days.map((day, i) => {
          const items = byPosition(day.items)
          const shown = only ? items.filter((x) => x.is_must_visit) : items
          return (
            <li key={day.id} className="relative" style={{ '--c': dayColor(i) } as CSSProperties}>
              {days.length > 1 && (
                <i aria-hidden="true" className={cx('absolute left-[32px] w-2 bg-(--c)', i === 0 ? 'top-7' : 'top-0', i === days.length - 1 ? 'h-7' : 'bottom-0')} />
              )}
              <button
                type="button"
                onClick={() => setDayIndex(i)}
                className="relative flex w-full items-start gap-3 pl-5 text-left hover:bg-ground focus-visible:-outline-offset-3"
              >
                <i aria-hidden="true" className="relative mt-3 grid size-8 shrink-0 place-items-center rounded-full border-4 border-(--c) bg-paper text-15 leading-none font-bold not-italic">
                  {i + 1}
                </i>
                <span className={cx('min-w-0 flex-1 py-3 pr-5', i < days.length - 1 && 'border-b border-line')}>
                  <span className="sr-only">{i + 1}일차, </span>
                  <b className="block">
                    {longDate(day.date)}
                    {day.label && <span className="ml-1.5 font-normal">{day.label}</span>}
                  </b>
                  <span className="block text-14 break-words">
                    {shown.length
                      ? shown.map((x, k) => (
                          <Fragment key={x.id}>
                            {k > 0 && ', '}
                            {x.is_must_visit ? (
                              <b>
                                <span className="mr-0.5 inline-block align-[-2px]">
                                  <Star size={15} label="꼭 갈 곳" />
                                </span>
                                {x.title}
                              </b>
                            ) : (
                              x.title
                            )}
                          </Fragment>
                        ))
                      : <span className="text-ink-2">{only ? '꼭 갈 곳이 없어요' : '아직 정한 곳이 없어요'}</span>}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </>
  )
}
