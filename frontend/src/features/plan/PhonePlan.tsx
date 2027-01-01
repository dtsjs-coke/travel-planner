/**
 * 휴대폰의 일정 탭(ADR-0020): 지도 아래의 손잡이 줄, 다음 갈 곳, 장소 목록. 목록과 지도가 함께 움직인다.
 * 지도 상자는 `TripPage`가 바로 위에 둔다. 이 상자는 자리를 만들지 않아(`contents`) 줄들이 지도와 높이를 나눈다.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { Button, LinkButton, TextButton } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Icon, Star } from '../../components/ui/Icon'
import { Pane } from '../../components/ui/Layout'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { longDate } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { findNextPlace } from '../../lib/travelCalc'
import { directionsUrl } from '../../lib/travelText'
import type { ItineraryItem } from '../../types/models'
import { useTripMap, usePlanLink } from '../shell/mapContext'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { createCamera } from './camera'
import { EmptyDay } from './DayPlan'
import { ArchiveButton, Bookings, DayRoute } from './DayRoute'
import { useReorderFocus } from './focusBack'
import { NoDates } from './PlanPane'
import { createPlanSync } from './planSync'
import { Reorder } from './Reorder'
import { chosenTravel } from './route'
import { byPosition, timeText } from './stops'
import type { MapSize, PhoneMap } from './usePhoneMap'
import { useStopToggles } from './useVisit'

interface Props {
  phone: PhoneMap
  /** 지금 지도가 보이는지 */
  mapOn: boolean
  /** 지도를 쓸 수 없으면 손잡이도 없다 */
  mapReady: boolean
  mapBox: RefObject<HTMLDivElement | null>
  /** 지도의 "일정이 다 보이게" */
  fit: { run: () => void } | null
}

export function PhonePlan(props: Props) {
  const { days, dayIndex } = useTrip()
  const reorder = useBackLayer('reorder')
  const day = days[dayIndex]
  if (!days.length) return <NoDates />
  if (day && reorder.isOpen) {
    return (
      <Pane label="일정">
        <Reorder key={day.id} day={day} />
      </Pane>
    )
  }
  return <List {...props} />
}

function List({ phone, mapOn, mapReady, mapBox, fit }: Props) {
  const { days, dayIndex, setDayIndex, todayIndex } = useTrip()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const add = useBackLayer('add')
  const stop = useBackLayer('stop')
  const reorder = useBackLayer('reorder')
  const map = useTripMap()
  const link = usePlanLink()
  const camera = useMemo(() => createCamera(map), [map])
  const [selected, setSelected] = useTripState<number | null>('route.sel', null)
  const [, setFollow] = useTripState('plan.follow', true)
  const [mustOnly, setMustOnly] = useTripState('plan.mustOnly', false)
  useReorderFocus()

  const day = days[dayIndex]
  const shown = useMemo(() => (day ? [day] : days), [day, days])
  const musts = shown.flatMap((d) => d.items).filter((i) => i.is_must_visit).length
  const only = !day && mustOnly && musts > 0
  const stops = useMemo(() => shown.flatMap((d) => byPosition(d.items)).filter((i) => !only || i.is_must_visit), [shown, only])
  const today = day && dayIndex === todayIndex ? byPosition(day.items) : []

  const [sync] = useState(createPlanSync)
  const attach = useCallback((el: HTMLDivElement | null) => sync.attach(el), [sync])
  useLayoutEffect(() =>
    sync.update({
      stops,
      mapOn,
      camera,
      fit,
      changed: ({ id, following }) => {
        setSelected(id)
        setFollow(following)
      },
    }),
  )

  // 날을 바꾸거나 들어오면 보던 곳, 오늘이면 다음 갈 곳, 아니면 첫 장소부터 본다.
  const ids = stops.map((i) => i.id).join(',')
  const seen = useRef<number | null>(null)
  const start = useRef<number | null>(null)
  useLayoutEffect(() => {
    const next = findNextPlace(days)?.id
    start.current = [selected, next].find((id) => stops.some((i) => i.id === id)) ?? stops[0]?.id ?? null
  })
  useLayoutEffect(() => {
    sync.begin(start.current, seen.current !== dayIndex)
    seen.current = dayIndex
  }, [sync, dayIndex, ids])
  // 거르기만 바뀌면 지도의 장소는 그대로라 저절로 맞춰지지 않는다.
  useEffect(() => sync.refit(), [sync, only])
  useEffect(() => sync.stop, [sync])
  useEffect(() => camera.stop, [camera])

  useEffect(() => {
    link.set({ pick: (id) => sync.pick(id, 'map'), fitted: sync.fitted, recenter: sync.recenter })
    return () => link.set(null)
  }, [link, sync])

  // 목록과 지도가 나눠 갖는 높이가 바뀌면 지금 줄이 가려지지 않게 한다.
  useLayoutEffect(() => sync.resized(), [sync, mapOn, phone.size, phone.drag])
  useEffect(() => {
    if (!map || !mapOn) return
    let timer = 0
    const box = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(sync.refit, 120)
    })
    box.observe(map.getDiv())
    const listener = map.addListener('dragstart', sync.dragged)
    return () => {
      clearTimeout(timer)
      box.disconnect()
      listener.remove()
    }
  }, [map, mapOn, sync])

  const openStop = (item: ItineraryItem) => stop.open(String(item.id))
  const count = stops.length
  const tools = todayIndex >= 0 && todayIndex !== dayIndex
  return (
    <section aria-label="일정" className="contents">
      <div className="flex min-h-13 shrink-0 items-center gap-1.5 border-y border-line bg-paper pr-3 pl-1.5">
        {mapReady ? <Handle phone={phone} mapBox={mapBox} listHeight={sync.height} /> : <span className="w-2.5" />}
        <h2 className="line-clamp-2 min-w-0 flex-1 text-18 leading-tight font-bold narrow:text-16">
          {day ? longDate(day.date) : '전체 일정'}
          {day?.label && <span className="ml-1.5 text-14 font-normal">{day.label}</span>}
          {count > 0 && <small className="ml-1.5 text-14 font-normal whitespace-nowrap text-ink-2">{only ? `꼭 갈 곳 ${count}곳` : `${count}곳`}</small>}
        </h2>
        {day && <Button icon="plus" locked={locked} className="min-h-11! shrink-0 px-3" onClick={() => !blocked() && add.open(String(day.id))}>추가</Button>}
      </div>
      {today.length > 0 && <NextBar items={today} onVisited={(id) => sync.pick(id, 'map')} />}
      <div
        key={dayIndex}
        ref={attach}
        data-plan-list
        onScroll={sync.onScroll}
        onScrollEnd={sync.onScrollEnd}
        onTouchStart={(e) => sync.onTouch(e.touches.length)}
        onTouchEnd={(e) => sync.onTouch(e.touches.length)}
        onTouchCancel={(e) => sync.onTouch(e.touches.length)}
        onPointerDown={sync.onUser}
        onWheel={sync.onUser}
        onKeyDown={sync.onUser}
        className={cx('relative min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain', mapOn && phone.size === 2 && phone.drag === null ? 'h-24 shrink-0' : 'flex-1')}
      >
        {(tools || (day ? !viewer : musts > 0)) && (
          <div className="flex flex-wrap items-center justify-end gap-x-3 px-4">
            {tools && <TextButton onClick={() => setDayIndex(todayIndex)}>오늘 보기</TextButton>}
            {day && <ArchiveButton day={day} />}
            {day && count > 1 && (
              <TextButton data-reorder-open locked={locked} onClick={() => !blocked() && reorder.open()}>순서 바꾸기</TextButton>
            )}
            {!day && musts > 0 && (
              <Chip kind="toggle" pressed={only} className="my-1.5" onClick={() => setMustOnly(!only)}>
                <Star size={18} label={null} />
                꼭 갈 곳만
              </Chip>
            )}
          </div>
        )}
        {shown.map((d) => {
          const i = days.indexOf(d)
          const has = only ? d.items.some((x) => x.is_must_visit) : d.items.length > 0
          return (
            <section key={d.id} aria-label={`${i + 1}일차`} className={cx(!day && 'pb-2')}>
              {!day && (
                <h3 className="flex items-baseline gap-2 bg-ground px-5 py-2 text-15 font-bold">
                  <span className="border-b-4" style={{ borderColor: dayColor(i) }}>{i + 1}일차</span>
                  <span className="min-w-0">
                    {longDate(d.date)}
                    {d.label && <span className="ml-1.5 font-normal break-words">{d.label}</span>}
                  </span>
                </h3>
              )}
              {!only && <Bookings day={d} />}
              {(has || (!only && !!d.memos?.length)) && (
                <DayRoute
                  day={d}
                  dayIndex={i}
                  mustOnly={only}
                  current={mapOn ? selected : null}
                  onStop={mapOn ? (item) => sync.pick(item.id, 'list') : openStop}
                  onDetail={mapOn ? openStop : undefined}
                />
              )}
              {!has && (day ? <EmptyDay /> : <p className="px-5 py-3 text-14 text-ink-2">{only ? '꼭 갈 곳이 없어요' : '아직 정한 곳이 없어요'}</p>)}
            </section>
          )
        })}
        {day && dayIndex + 1 < days.length && (
          <button
            type="button"
            onClick={() => setDayIndex(dayIndex + 1)}
            className="mt-2 flex min-h-13 w-full items-center justify-center gap-1.5 border-t border-line text-15 font-bold focus-visible:-outline-offset-3"
          >
            {dayIndex + 2}일차 이어 보기
            <Icon name="right" size={20} />
          </button>
        )}
      </div>
    </section>
  )
}

const SIZES = ['목록만', '반반', '지도 크게'] as const

/** 지도 크기를 바꾸는 손잡이. 누르면 다음 크기, 끌면 손을 놓은 자리에서 가까운 크기 */
function Handle({ phone, mapBox, listHeight }: { phone: PhoneMap; mapBox: RefObject<HTMLDivElement | null>; listHeight: () => number }) {
  const { size, setSize, setDrag } = phone
  const held = useRef<{ id: number; y: number; height: number; total: number; at: number | null } | null>(null)
  const dragged = useRef(false)

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    dragged.current = false
    if (e.button !== 0) return
    const height = size === 0 ? 0 : (mapBox.current?.clientHeight ?? 0)
    held.current = { id: e.pointerId, y: e.clientY, height, total: height + listHeight(), at: null }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    const h = held.current
    if (!h || h.id !== e.pointerId) return
    const by = e.clientY - h.y
    if (h.at === null && Math.abs(by) < 5) return
    dragged.current = true
    h.at = Math.min(Math.max(h.height + by, 0), Math.max(0, h.total - 96))
    setDrag(h.at)
  }
  const up = (e: PointerEvent) => {
    const h = held.current
    if (!h || h.id !== e.pointerId) return
    held.current = null
    if (h.at === null) return
    const steps = [0, h.total / 2, h.total - 96]
    const near = steps.map((s) => Math.abs(s - h.at!))
    if (e.type === 'pointerup') setSize(near.indexOf(Math.min(...near)) as MapSize)
    setDrag(null)
  }
  return (
    <button
      type="button"
      aria-label={`지도 크기 ${SIZES[size]}. 눌러서 ${SIZES[(size + 1) % 3]} 보기`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onClick={(e) => {
        // 끌고 놓은 것은 누른 것이 아니다. 글쇠로 누르면 `detail`이 0이다.
        if (dragged.current && e.detail) return
        setSize(((size + 1) % 3) as MapSize)
      }}
      onKeyDown={(e) => {
        const to = { ArrowUp: size - 1, ArrowDown: size + 1, Home: 0, End: 2 }[e.key]
        if (to === undefined) return
        e.preventDefault()
        setSize(Math.min(2, Math.max(0, to)) as MapSize)
      }}
      className="grid size-11 shrink-0 cursor-ns-resize touch-none place-items-center"
    >
      <span aria-hidden="true" className="grid h-7.5 w-8.5 content-center justify-items-center gap-1 rounded-lg bg-ground *:h-0.5 *:w-5 *:rounded-sm *:bg-ink-2">
        <i />
        <i />
      </span>
    </button>
  )
}

/** 여행 중 오늘: 다음 갈 곳과 길찾기, 다녀왔어요 */
function NextBar({ items, onVisited }: { items: ItineraryItem[]; onVisited: (next: number) => void }) {
  const { days, todayIndex } = useTrip()
  const { visit, locked } = useStopToggles()
  const index = items.findIndex((i) => !i.departure_from_id && !i.visited_at)
  const next = items[index]
  const box = 'flex min-h-14 shrink-0 items-center gap-1.5 border-b border-line bg-ground py-1 pr-3 pl-4'
  if (!next) {
    const tomorrow = byPosition(days[todayIndex + 1]?.items ?? [])[0]
    const time = tomorrow && timeText(tomorrow)?.slice(0, 5)
    return (
      <section aria-label="다음 갈 곳" className={box}>
        <p className="min-w-0 text-14">
          <b className="block text-15">오늘 갈 곳을 모두 다녀왔어요</b>
          {tomorrow ? `내일은 ${time ? `${time}에 ` : ''}${tomorrow.title}부터예요.` : '남은 일정이 없어요. 조심히 돌아가세요.'}
        </p>
      </section>
    )
  }
  const time = next.start_time?.slice(0, 5)
  return (
    <section aria-label="다음 갈 곳" className={box}>
      <p className="min-w-0 flex-1 leading-tight">
        <span className="block text-13 text-ink-2">다음 갈 곳{time && ` ${time}`}</span>
        <b className="line-clamp-2 text-15 break-words">{next.title}</b>
      </p>
      <LinkButton variant="primary" className="min-h-11! shrink-0 px-2.5 text-14" href={directionsUrl(next, { travel: chosenTravel(items[index - 1], next) })}>길찾기</LinkButton>
      <Button
        locked={locked}
        className="min-h-11! shrink-0 px-2.5 text-14"
        onClick={() => {
          const after = items.find((i) => i.id !== next.id && !i.departure_from_id && !i.visited_at)
          void visit(next, true).then((done) => done && after && onVisited(after.id))
        }}
      >
        다녀왔어요
      </Button>
    </section>
  )
}
