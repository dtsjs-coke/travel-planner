/** 하루 일정(6.5, PC): 지금 칸, 날짜 제목, 그날의 예약, 일정 줄. 휴대폰은 `PhonePlan`. */
import { Button, LinkButton, TextButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { Empty } from '../../components/ui/Row'
import { StationSign } from '../../components/ui/StationSign'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { longDate } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { directionsUrl } from '../../lib/travelText'
import type { ItineraryItem, TripBundle } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { ArchiveButton, Bookings, DayRoute } from './DayRoute'
import { useReorderFocus } from './focusBack'
import { chosenTravel, routeLeg } from './route'
import { byPosition, timeText } from './stops'
import { useStopToggles } from './useVisit'

type Day = TripBundle['days'][number]

export function DayPlan({ day }: { day: Day }) {
  const { dayIndex, todayIndex, setDayIndex } = useTrip()
  const { blocked, locked } = useTripSave()
  const stop = useBackLayer('stop')
  const reorder = useBackLayer('reorder')
  const [, setSelected] = useTripState<number | null>('route.sel', null)
  const items = byPosition(day.items)
  useReorderFocus()

  const openStop = (item: ItineraryItem) => {
    setSelected(item.id)
    stop.open(String(item.id))
  }

  return (
    <>
      {todayIndex === dayIndex && items.length > 0 && <NowBlock items={items} />}
      {/* 좁으면 단추들이 제목 아래 줄로 내려간다 */}
      <div className="flex flex-wrap items-center gap-x-2 px-5 pt-3 pb-1">
        <h2 className="min-w-0 flex-auto text-18 font-bold">
          {longDate(day.date)}
          {day.label && <span className="ml-1.5 font-normal break-words">{day.label}</span>}
          {items.length > 0 && <small className="ml-2 text-14 font-normal whitespace-nowrap text-ink-2">{items.length}곳</small>}
        </h2>
        <div className="ml-auto flex flex-wrap gap-x-3">
          {todayIndex >= 0 && todayIndex !== dayIndex && <TextButton onClick={() => setDayIndex(todayIndex)}>오늘 보기</TextButton>}
          <ArchiveButton day={day} />
          {items.length > 1 && (
            <TextButton data-reorder-open locked={locked} onClick={() => !blocked() && reorder.open()}>순서 바꾸기</TextButton>
          )}
        </div>
      </div>
      <Bookings day={day} />
      <div className="pb-3">
        {(items.length > 0 || !!day.memos?.length) && <DayRoute day={day} dayIndex={dayIndex} onStop={openStop} />}
        {!items.length && <EmptyDay />}
      </div>
    </>
  )
}

export function EmptyDay() {
  const { setTab } = useTrip()
  const viewer = useViewer()
  return (
    <Empty
      title="아직 정한 곳이 없어요"
      action={
        !viewer && (
          <Button onClick={() => setTab('find')}>
            <Icon name="search" size={20} />
            주변 명소 둘러보기
          </Button>
        )
      }
    >
      {!viewer && '가고 싶은 곳을 하나만 넣어도 돼요.'}
    </Empty>
  )
}

export function NowBlock({ items }: { items: ItineraryItem[] }) {
  const { days, todayIndex } = useTrip()
  const { visit, locked } = useStopToggles()
  const viewer = useViewer()
  const index = items.findIndex((i) => !i.departure_from_id && !i.visited_at)
  const next = items[index]
  const box = 'border-b-8 border-ground px-5 pt-3.5 pb-4.5'

  if (!next) {
    const tomorrow = byPosition(days[todayIndex + 1]?.items ?? [])[0]
    const time = tomorrow && timeText(tomorrow)?.slice(0, 5)
    return (
      <section className={box}>
        <h2 className="text-18 font-bold">오늘 갈 곳을 모두 다녀왔어요</h2>
        <p className="text-ink-2">
          {tomorrow ? `내일은 ${time ? `${time}에 ` : ''}${tomorrow.title}부터예요.` : '남은 일정이 없어요. 조심히 돌아가세요.'}
        </p>
      </section>
    )
  }
  const leg = index > 0 ? routeLeg(items[index - 1], next) : null
  const time = next.start_time?.slice(0, 5)
  return (
    <section className={box} aria-label="다음 갈 곳">
      <p className="mb-2 text-14">
        <b>다음 갈 곳</b>
        {time ? ` ${time}까지` : ''}
        {leg ? `, ${[leg.text, leg.distance].filter(Boolean).join(' ')}` : ''}
      </p>
      <StationSign name={next.title} color={dayColor(todayIndex)} left={items[index - 1]?.title} right={items[index + 1]?.title} />
      <div className={cx('mt-3 grid gap-2', !viewer && 'grid-cols-2 narrow:grid-cols-1')}>
        <LinkButton variant="primary" icon="nav" href={directionsUrl(next, { travel: chosenTravel(items[index - 1], next) })}>길찾기</LinkButton>
        <Button icon="check" locked={locked} onClick={() => void visit(next, true)}>다녀왔어요</Button>
      </div>
    </section>
  )
}
