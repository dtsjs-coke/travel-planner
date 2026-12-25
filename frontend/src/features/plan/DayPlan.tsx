/** 하루 일정(6.5): 지금 칸, 날짜 제목, 그날의 예약, 일정 줄. */
import { Fragment, useEffect } from 'react'
import { Button, LinkButton, TextButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { Empty, Row } from '../../components/ui/Row'
import { StationSign } from '../../components/ui/StationSign'
import { Leg, StopList, StopRow } from '../../components/ui/Stops'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { longDate } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { findNextPlace } from '../../lib/travelCalc'
import { directionsUrl, legInfo } from '../../lib/travelText'
import type { ItineraryItem, TripBundle } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { focusBack } from './focusBack'
import { byPosition, subText, timeText } from './stops'
import { useStopToggles } from './useVisit'

type Day = TripBundle['days'][number]

export function DayPlan({ day }: { day: Day }) {
  const { bundle, days, dayIndex, todayIndex, setDayIndex, setTab } = useTrip()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const desktop = useIsDesktop()
  const stop = useBackLayer('stop')
  const reorder = useBackLayer('reorder')
  const [, setSelected] = useTripState<number | null>('route.sel', null)
  // 준비 탭의 정보 모음이 보이게 맞춘다(1-라가 쓰는 키).
  const [, setPrepView] = useTripState<'info' | 'tasks'>('prep.view', 'info')
  const [, setPrepKind] = useTripState<string>('prep.kind', 'all')
  const [, setPrepFocus] = useTripState<number | null>('prep.focus', null)
  const items = byPosition(day.items)
  useEffect(() => {
    if (!focusBack.reorder) return
    focusBack.reorder = false
    // 다른 곳을 눌러서 나간 것이면 초점을 뺏지 않는다.
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-reorder-open]')?.focus({ preventScroll: true })
  }, [])
  const next = findNextPlace(days)
  const books = bundle.notes
    .filter((n) => n.booking_date === day.date)
    .sort((a, b) => (a.booking_time ?? '99').localeCompare(b.booking_time ?? '99'))

  const openStop = (item: ItineraryItem) => {
    if (desktop) setSelected(item.id)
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
        <div className="ml-auto flex shrink-0 gap-3">
          {todayIndex >= 0 && todayIndex !== dayIndex && <TextButton onClick={() => setDayIndex(todayIndex)}>오늘 보기</TextButton>}
          {items.length > 1 && (
            <TextButton data-reorder-open locked={locked} onClick={() => !blocked() && reorder.open()}>순서 바꾸기</TextButton>
          )}
        </div>
      </div>
      {books.map((note) => (
        <Row
          key={note.id}
          icon="ticket"
          title={
            <span className="font-normal break-words">
              {note.booking_time && <b>{note.booking_time.slice(0, 5)} </b>}
              {note.title}
            </span>
          }
          sub="예약 확인하기"
          onClick={() => {
            setPrepView('info')
            setPrepKind('all')
            setPrepFocus(note.id)
            setTab('prep')
          }}
        />
      ))}
      {items.length ? (
        <StopList color={dayColor(dayIndex)} className="pb-3">
          {items.map((item, i) => {
            const after = items[i + 1]
            const leg = after ? legInfo(item, after) : null
            return (
              <Fragment key={item.id}>
                <StopRow
                  id={`stop-${item.id}`}
                  no={i + 1}
                  name={item.title}
                  sub={subText(item)}
                  time={timeText(item)}
                  must={item.is_must_visit}
                  visited={!!item.visited_at}
                  next={next?.id === item.id}
                  first={i === 0}
                  last={!after}
                  onClick={() => openStop(item)}
                />
                {after && <Leg walk={leg?.walk}>{leg && [leg.text, leg.distance].filter(Boolean).join(', ')}</Leg>}
              </Fragment>
            )
          })}
        </StopList>
      ) : (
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
      )}
    </>
  )
}

function NowBlock({ items }: { items: ItineraryItem[] }) {
  const { days, todayIndex } = useTrip()
  const { visit, locked } = useStopToggles()
  const viewer = useViewer()
  const index = items.findIndex((i) => !i.visited_at)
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
  const leg = index > 0 ? legInfo(items[index - 1], next) : null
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
        <LinkButton variant="primary" icon="nav" href={directionsUrl(next)}>길찾기</LinkButton>
        <Button icon="check" locked={locked} onClick={() => void visit(next, true)}>다녀왔어요</Button>
      </div>
    </section>
  )
}
