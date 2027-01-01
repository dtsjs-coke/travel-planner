/** 하루의 줄: 그날의 예약, 장소, 장소 사이의 이동과 메모. PC의 하루 일정과 휴대폰의 목록이 함께 쓴다. */
import { Fragment } from 'react'
import { reorderItems } from '../../api/items'
import { TextButton } from '../../components/ui/Button'
import { Row } from '../../components/ui/Row'
import { Leg, MemoRow, StopList, StopRow } from '../../components/ui/Stops'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { dayColor } from '../../lib/dayColors'
import { findNextPlace } from '../../lib/travelCalc'
import { legText } from '../../lib/travelText'
import type { ItineraryItem, TripBundle } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { curOf, money } from '../spend/money'
import { legExpenses, legOf, memoSlots, routeLeg } from './route'
import { byPosition, moveOrder, pinLabel, subText, timeText } from './stops'
import { useStopDrag } from './useStopDrag'

type Day = TripBundle['days'][number]

export function ArchiveButton({ day }: { day: Day }) {
  const { days } = useTrip()
  const archive = useBackLayer('archive')
  const count = days.reduce((n, d) => n + (d.archived_items?.length ?? 0), 0)
  if (useViewer()) return null
  return <TextButton onClick={() => archive.open(String(day.id))}>보관함{count > 0 && ` (${count})`}</TextButton>
}

/** 정보 모음에 날짜를 적어 올린 예약 */
export function Bookings({ day }: { day: Day }) {
  const { bundle, setTab } = useTrip()
  // 준비 탭의 정보 모음이 보이게 맞춘다(1-라가 쓰는 키).
  const [, setPrepView] = useTripState<'info' | 'tasks'>('prep.view', 'info')
  const [, setPrepKind] = useTripState<string>('prep.kind', 'all')
  const [, setPrepFocus] = useTripState<number | null>('prep.focus', null)
  return bundle.notes
    .filter((n) => n.booking_date === day.date)
    .sort((a, b) => (a.booking_time ?? '99').localeCompare(b.booking_time ?? '99'))
    .map((note) => (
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
    ))
}

interface Props {
  day: Day
  dayIndex: number
  onStop: (item: ItineraryItem) => void
  /** 지도와 함께 볼 때만 */
  onDetail?: (item: ItineraryItem) => void
  current?: number | null
  /** 꼭 갈 곳만. 이동과 메모는 뺀다 */
  mustOnly?: boolean
}

export function DayRoute({ day, dayIndex, onStop, onDetail, current, mustOnly }: Props) {
  const { days, bundle } = useTrip()
  const viewer = useViewer()
  const leg = useBackLayer('leg')
  const memo = useBackLayer('memo')
  const all = byPosition(day.items)
  const items = mustOnly ? all.filter((i) => i.is_must_visit) : all
  const slots = memoSlots(all, mustOnly ? [] : day.memos)
  const next = findNextPlace(days)
  const { optimistic, locked } = useTripSave()
  const movable = !viewer && !locked && !mustOnly && items.filter((i) => !pinLabel(i)).length > 1
  const drag = useStopDrag(items, movable, (from, to) => {
    const ids = moveOrder(items, from, to)
    if (!ids) return
    const ordered = ids.map((id, position) => ({ ...items.find((item) => item.id === id)!, position }))
    void optimistic((before) => ({
      ...before,
      days: before.days.map((d) => d.id === day.id ? { ...d, items: ordered } : d),
    }), () => reorderItems(day.id, ids))
  })

  const memos = (slot: number) =>
    slots[slot].map((m) => (
      <MemoRow
        key={`m${m.id}`}
        id={`memo-${m.id}`}
        text={m.text}
        time={m.time?.slice(0, 5)}
        line={slot > 0 && slot < all.length}
        onClick={() => memo.open(String(m.id))}
      />
    ))
  const legRow = (from: ItineraryItem, to: ItineraryItem) => {
    const info = routeLeg(from, to)
    const { mode, memo: note } = legOf(from, to)
    const costs = legExpenses(bundle.expenses, from, to)
    const fare = costs.length > 1 ? `이동비 ${costs.length}건`
      : costs.length ? money(costs[0].amount, curOf(bundle.currencies, costs[0].currency)) : ''
    const description = info ? legText(info) : note ? '이동 메모' : viewer ? '' : '이동수단 미정'
    const text = [description, fare].filter(Boolean).join(' · ')
    return (
      <Leg
        icon={info?.icon ?? 'route'}
        shape={info?.shape}
        text={text}
        memo={note}
        chosen={mode !== null}
        label={`${from.title}에서 ${to.title}까지, ${text}${note ? ', 메모 있음' : ''}. 경로 보기`}
        onClick={text ? () => leg.open(`${from.id}-${to.id}`) : undefined}
      />
    )
  }

  return (
    <>
    {movable && <p className="px-5 text-13 text-ink-2">장소를 길게 눌러 위아래로 옮겨 보세요.</p>}
    <StopList ref={drag} color={dayColor(dayIndex)}>
      {memos(0)}
      {items.map((item, i) => {
        const at = all.indexOf(item)
        const after = mustOnly ? undefined : items[i + 1]
        return (
          <Fragment key={item.id}>
            <StopRow
              id={`stop-${item.id}`}
              stopId={item.id}
              no={at + 1}
              name={item.title}
              sub={subText(item)}
              time={timeText(item)}
              must={item.is_must_visit}
              visited={!!item.visited_at}
              next={next?.id === item.id}
              current={current === item.id}
              first={i === 0}
              last={i === items.length - 1}
              onClick={() => onStop(item)}
              onDetail={onDetail && (() => onDetail(item))}
            />
            {!mustOnly && memos(i + 1)}
            {after && legRow(item, after)}
          </Fragment>
        )
      })}
    </StopList>
    </>
  )
}
