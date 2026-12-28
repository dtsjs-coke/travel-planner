/** 일정 지도(8.2, 8.3)의 네 자리: 날짜 노선(휴대폰), 지도 안의 층, 지도 위 HTML, 장소 카드(PC). */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { AdvancedMarker, AdvancedMarkerAnchorPoint, CollisionBehavior, Polyline } from '@vis.gl/react-google-maps'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon, Star } from '../../components/ui/Icon'
import { RouteLine } from '../../components/ui/RouteLine'
import { DayNo } from '../../components/ui/Tags'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { dayColor } from '../../lib/dayColors'
import { nearestAt, nextInStack, type Target } from '../../lib/hit'
import { cut } from '../../lib/korean'
import { findNextPlace, formatDistance, straightDistanceM } from '../../lib/travelCalc'
import { directionsUrl, legText, type LegShape } from '../../lib/travelText'
import type { ItineraryItem } from '../../types/models'
import { usePress } from '../find/mapCommon'
import { useFitBounds, usePlanLink, useTripMap } from '../shell/mapContext'
import type { LatLng } from '../shell/mapTypes'
import { useTrip, useTripState } from '../shell/tripContext'
import { coreByDay, corePoints, edgeSpot, placeLabels, project, samePlace, type EdgeSpot, type LabelSide } from './mapMath'
import { chosenTravel, routeLeg } from './route'
import { byPosition } from './stops'

/** 표식에서 이름표가 붙는 자리 */
const LABEL_AT: Record<LabelSide, string> = {
  below: 'top-full left-1/2 mt-0.5 -translate-x-1/2',
  above: 'bottom-full left-1/2 mb-2.5 -translate-x-1/2',
  right: 'top-1/2 left-full ml-1 -translate-y-1/2',
  left: 'top-1/2 right-full mr-1 -translate-y-1/2',
}

/** 휴대폰: 지도 위쪽의 날짜 노선 */
export function RouteTop() {
  const { days, dayIndex, setDayIndex } = useTrip()
  const { picked, single } = useRouteStops()
  return (
    <RouteLine
      showAll
      days={days.map((d) => ({ date: d.date, count: d.items.length }))}
      selected={dayIndex}
      viewing={single ? undefined : picked?.dayIndex}
      onSelect={setDayIndex}
    />
  )
}

interface Stop {
  item: ItineraryItem
  dayIndex: number
  /** 그날의 몇 번째(0부터) */
  index: number
}

/** 지도에 보이는 장소들(고른 날 또는 전체)과 고른 곳 */
function useRouteStops() {
  const { days, dayIndex } = useTrip()
  const [picked, setPicked] = useTripState<number | null>('route.sel', null)
  const stops: Stop[] = days.flatMap((day, d) =>
    dayIndex >= 0 && d !== dayIndex ? [] : byPosition(day.items).map((item, index) => ({ item, dayIndex: d, index })),
  )
  const next = findNextPlace(days)
  return { stops, picked: stops.find((s) => s.item.id === picked), next, setPicked, single: dayIndex >= 0 }
}

type Located = Stop & LatLng

const located = (stops: Stop[]): Located[] =>
  stops.flatMap((s) => (s.item.lat !== null && s.item.lng !== null ? [{ ...s, lat: s.item.lat, lng: s.item.lng }] : []))

function useZoom(map: google.maps.Map | null) {
  const [zoom, setZoom] = useState(13)
  useEffect(() => {
    if (!map) return
    const listener = map.addListener('idle', () => setZoom(map.getZoom() ?? 13))
    return () => listener.remove()
  }, [map])
  return zoom
}

/** `<Map>` 안에 그리는 층 */
export function RouteLayer() {
  const { dayIndex } = useTrip()
  const { stops, picked, next, setPicked, single } = useRouteStops()
  const link = usePlanLink()
  const map = useTripMap()
  const zoom = useZoom(map)
  const points = located(stops)
  const fit = single ? corePoints(points) : coreByDay(points)
  useFitBounds(
    fit.map(({ lat, lng }) => ({ lat, lng })),
    `${dayIndex}:${points.map((p) => p.item.id).join(',')}`,
    { label: '일정이 다 보이게' },
  )

  const size = (p: Located) => {
    const on = p.item.id === picked?.item.id
    if (single) return on ? 34 : p.item.id === next?.id ? 32 : 26
    return p.index === 0 || on ? 22 : 11
  }
  // 전체 보기에서는 고른 곳과 꼭 갈 곳에만 이름을 붙인다.
  const labels = placeLabels(
    points.map((p) => ({
      id: p.item.id,
      name: p.item.title,
      lat: p.lat,
      lng: p.lng,
      r: size(p) / 2,
      rank: p.item.id === picked?.item.id ? 0 : p.item.is_must_visit ? 1 : single ? 2 : 9,
    })).map((l) => (l.rank === 9 ? { ...l, name: '' } : l)),
    zoom,
  )
  const lines = useLines(points, single)
  const pressed = usePress()

  // 휴대폰은 목록도 그 줄로 넘어간다.
  const choose = (id: number) => {
    const list = link.get()
    if (list) list.pick(id)
    else setPicked(id)
  }

  /** 누르는 상자가 겹치므로 눌린 상자의 주인(`own`)이 아니라 누른 자리로 고른다. 글쇠로 눌렀으면 주인 그대로 */
  const press = (own: number) => {
    const p = pressed()
    if (p?.dragged) return
    const mid = map?.getCenter()
    if (!map || !p || !mid) return choose(own)
    const div = map.getDiv()
    const frame = div.getBoundingClientRect()
    const now = map.getZoom() ?? 13
    const c = project({ lat: mid.lat(), lng: mid.lng() }, now)
    const targets: Target[] = points.map((q) => {
      const at = project(q, now)
      return { id: String(q.item.id), x: at.x - c.x + frame.width / 2, y: at.y - c.y + frame.height / 2, small: size(q) < 20 }
    })
    const boxes = [...div.querySelectorAll<HTMLElement>('[data-label]')].map((el) => {
      const r = el.getBoundingClientRect()
      return { id: el.dataset.label!, box: [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top] as [number, number, number, number] }
    })
    const hit = nearestAt({ x: p.x - frame.left, y: p.y - frame.top }, targets, boxes)
    choose(hit ? Number(nextInStack(hit, picked ? String(picked.item.id) : null, targets)) : own)
  }

  return (
    <>
      {lines}
      {points.map((p) => {
        const on = p.item.id === picked?.item.id
        const numbered = single || p.index === 0 || on
        const filled = !single || !!p.item.visited_at
        const px = size(p)
        const side = single || on || p.item.is_must_visit ? labels.get(p.item.id) : undefined
        return (
          <AdvancedMarker
            key={p.item.id}
            position={{ lat: p.lat, lng: p.lng }}
            title={`${p.dayIndex + 1}일차 ${p.index + 1}번째, ${p.item.title}`}
            anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
            collisionBehavior={CollisionBehavior.REQUIRED_AND_HIDES_OPTIONAL}
            zIndex={on ? 1000 : p.item.id === next?.id ? 200 : p.item.is_must_visit ? 100 : numbered ? 20 : 10}
            onClick={() => press(p.item.id)}
          >
            <span className="relative block" style={{ '--c': dayColor(p.dayIndex), width: px, height: px } as CSSProperties}>
              <i
                className={cx(
                  'grid size-full place-items-center rounded-full leading-none font-bold not-italic',
                  numbered ? 'border-4 border-(--c) text-14' : 'border-3 border-(--c) bg-paper',
                  numbered && (filled ? 'bg-(--c) text-white' : 'bg-paper text-ink'),
                  on && 'shadow-[0_0_0_2px_var(--color-paper),0_0_0_4.5px_var(--color-ink)]',
                )}
              >
                {numbered ? (single ? p.index + 1 : p.dayIndex + 1) : null}
              </i>
              {p.item.is_must_visit && (
                <span className="absolute -top-2 -right-2">
                  <Star size={17} label={null} />
                </span>
              )}
              {side && (
                <span data-label={p.item.id} className={cx('absolute font-sans', LABEL_AT[side], 'text-13 leading-tight font-bold whitespace-nowrap text-ink [text-shadow:-2px_0_#fff,2px_0_#fff,0_-2px_#fff,0_2px_#fff,-1.5px_-1.5px_#fff,1.5px_1.5px_#fff,-1.5px_1.5px_#fff,1.5px_-1.5px_#fff]')}>
                  {cut(p.item.title, 14)}
                </span>
              )}
            </span>
          </AdvancedMarker>
        )
      })}
    </>
  )
}

/** 걷는 구간은 점선, 비행기와 배는 긴 점선, 그 밖은 실선. 전체 보기는 날마다 굵기 4 */
function useLines(points: Located[], single: boolean) {
  const shapes = points.map((p, i): LegShape => {
    const shape = (i > 0 && routeLeg(points[i - 1].item, p.item)?.shape) || 'solid'
    return shape === 'walk' && !single ? 'solid' : shape
  })
  const key = points.map((p, i) => `${p.item.id}:${p.lat},${p.lng}:${shapes[i]}`).join('|')
  return useMemo(() => {
    const segments = points.slice(1).flatMap((to, i) => {
      const from = points[i]
      if (from.dayIndex !== to.dayIndex) return []
      const shape = shapes[i + 1]
      const color = dayColor(from.dayIndex)
      const path = [
        { lat: from.lat, lng: from.lng },
        { lat: to.lat, lng: to.lng },
      ]
      return [
        <Polyline
          key={`${from.item.id}-${to.item.id}-${shape}`}
          path={path}
          strokeColor={color}
          strokeOpacity={shape === 'solid' ? 1 : 0}
          strokeWeight={single ? 6 : 4}
          icons={
            shape === 'walk'
              ? [{ icon: { path: google.maps.SymbolPath.CIRCLE, fillColor: color, fillOpacity: 1, strokeOpacity: 0, scale: 3 }, offset: '0', repeat: '10px' }]
              : shape === 'dashed'
                ? [{ icon: { path: 'M 0,-1 0,1', strokeColor: color, strokeOpacity: 1, strokeWeight: single ? 6 : 4, scale: 6 }, offset: '0', repeat: '20px' }]
                : []
          }
        />,
      ]
    })
    return segments
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 장소의 차례와 자리, 수단이 같으면 다시 만들지 않는다
  }, [key, single])
}

/** 휴대폰에서 알약이 오른쪽 단추 묶음과 왼쪽 위 단추를 비키게 한다. 가운데 기준 px */
function clearOf(spot: EdgeSpot, width: number, note: boolean): EdgeSpot {
  const x = Math.min(spot.x, width - 136)
  return { ...spot, x, y: note && x < 220 ? Math.max(spot.y, 78) : spot.y }
}

/** 지도 위 HTML: 화면 밖 장소의 방향과 거리(최대 3개, 같은 곳은 하나). 휴대폰은 "지금 장소로"도 */
export function RouteOverlay() {
  const map = useTripMap()
  const link = usePlanLink()
  const desktop = useIsDesktop()
  const { stops, picked, setPicked } = useRouteStops()
  const [following] = useTripState('plan.follow', true)
  const [view, setView] = useState<{ center: LatLng; zoom: number; width: number; height: number } | null>(null)
  useEffect(() => {
    if (!map) return
    const read = () => {
      const center = map.getCenter()
      const { clientWidth: width, clientHeight: height } = map.getDiv()
      if (center) setView({ center: { lat: center.lat(), lng: center.lng() }, zoom: map.getZoom() ?? 13, width, height })
    }
    const listener = map.addListener('idle', read)
    return () => listener.remove()
  }, [map])
  if (!map || !view) return null

  const nowhere = !desktop && !!picked && picked.item.lat === null
  const note = !desktop && (nowhere || !following)
  const outside = located(stops)
    // 지금 장소의 알약은 늘 보인다.
    .sort((a, b) => Number(b.item.id === picked?.item.id) - Number(a.item.id === picked?.item.id))
    .filter((p, i, all) => all.findIndex((o) => samePlace({ ...o, name: o.item.title }, { ...p, name: p.item.title })) === i)
    .flatMap((p) => {
      const spot = edgeSpot(p, view.center, view.zoom, view.width, view.height)
      return spot ? [{ ...p, spot: desktop ? spot : clearOf(spot, view.width, note) }] : []
    })
    // 같은 쪽에 몰려 겹치면 앞의 것만 보인다.
    .filter((p, i, all) => !all.slice(0, i).some((o) => Math.abs(o.spot.x - p.spot.x) < 150 && Math.abs(o.spot.y - p.spot.y) < 34))
    .slice(0, desktop ? 3 : 2)

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {note && (
        <div className="absolute top-2.5 left-2.5 z-1 max-w-[calc(100%-84px)]">
          {nowhere ? (
            <p role="status" className="rounded-ctl bg-paper px-3 py-2 text-14 font-bold shadow-float">위치를 아직 정하지 않았어요</p>
          ) : (
            <Button icon="fit" className="pointer-events-auto min-h-11 shadow-float" onClick={() => link.get()?.recenter()}>지금 장소로</Button>
          )}
        </div>
      )}
      {outside.map((p) => (
        <button
          key={p.item.id}
          type="button"
          onClick={() => {
            const list = link.get()
            if (list) return list.pick(p.item.id)
            setPicked(p.item.id)
            map.panTo({ lat: p.lat, lng: p.lng })
          }}
          className="pointer-events-auto absolute flex min-h-8 -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border-[2.5px] border-(--c) bg-paper px-2.5 text-13 font-bold whitespace-nowrap shadow-float"
          style={{ left: p.spot.x, top: p.spot.y, '--c': dayColor(p.dayIndex) } as CSSProperties}
        >
          <span aria-hidden="true" className="inline-block" style={{ rotate: `${p.spot.angle}deg` }}>
            <Icon name="right" size={14} />
          </span>
          {cut(p.item.title, 9)} {formatDistance(straightDistanceM(view.center, p) ?? 0)}
        </button>
      ))}
    </div>
  )
}

/** PC의 지도 위 카드: 고른 장소, 앞뒤 화살표, 길찾기 */
export function RouteCard() {
  const { stops, picked, setPicked, single } = useRouteStops()
  const stop = useBackLayer('stop')
  const map = useTripMap()
  if (!picked) return null
  const at = stops.indexOf(picked)
  const go = (to: Stop) => {
    setPicked(to.item.id)
    if (to.item.lat !== null && to.item.lng !== null) map?.panTo({ lat: to.item.lat, lng: to.item.lng })
  }
  const before = stops[at - 1]?.dayIndex === picked.dayIndex ? stops[at - 1].item : undefined
  const leg = before ? routeLeg(before, picked.item) : null
  const sub = [single ? '' : `${picked.dayIndex + 1}일차`, leg ? legText(leg) : picked.item.place_category].filter(Boolean).join(', ')
  return (
    <div className="flex min-h-21 shrink-0 items-center gap-1 rounded-ctl border-[1.5px] border-ink bg-paper px-2 py-2.5 shadow-float">
      <IconButton icon="back" label="앞 장소" disabled={at <= 0} onClick={() => go(stops[at - 1])} />
      <button type="button" onClick={() => stop.open(String(picked.item.id))} className="flex min-h-13 min-w-0 flex-1 items-center gap-2.5 rounded-ctl text-left">
        <DayNo no={picked.index + 1} color={dayColor(picked.dayIndex)} />
        <span className="min-w-0">
          <b className="line-clamp-2 break-words">{picked.item.title}</b>
          {sub && <small className="line-clamp-1 text-13 text-ink-2">{sub}</small>}
        </span>
      </button>
      <LinkButton variant="primary" href={directionsUrl(picked.item, { travel: chosenTravel(before, picked.item) })} className="shrink-0 px-3">길찾기</LinkButton>
      <IconButton icon="right" label="다음 장소" disabled={at >= stops.length - 1} onClick={() => go(stops[at + 1])} />
    </div>
  )
}
