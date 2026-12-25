/** 주변 찾기 지도의 표식 겹(8.4). 색은 여기서 종류만 뜻하고, 겉모양과 글자가 함께 간다. */
import { useEffect, useMemo, type CSSProperties, type RefObject } from 'react'
import { AdvancedMarker, Polyline } from '@vis.gl/react-google-maps'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { cx } from '../../components/ui/cx'
import { useTripMap } from '../shell/mapContext'
import { useTrip } from '../shell/tripContext'
import { project } from '../plan/mapMath'
import { nearestAt, type Target } from '../../lib/hit'
import { layoutMarkers, type Side } from './layoutMarkers'
import { onCircle, type Circle, type Item, type Point } from './model'
import { COMMON, onScreen, useLabelFont, usePress, useView } from './mapCommon'

const HALO = '[text-shadow:-2px_0_#fff,2px_0_#fff,0_-2px_#fff,0_2px_#fff,-1.5px_-1.5px_#fff,1.5px_1.5px_#fff,-1.5px_1.5px_#fff,1.5px_-1.5px_#fff]'
let ruler: CanvasRenderingContext2D | null = null
const TAG_ANGLES = [0, 20, -20, 40, -40, 180, 160, 200, 60, 120, 90, 140, 220, -60, 240, 270]

function textWidth(text: string) {
  ruler ??= document.createElement('canvas').getContext('2d')
  if (!ruler) return [...text].length * 13
  ruler.font = '700 13px Pretendard, "Malgun Gothic", sans-serif'
  return ruler.measureText(text).width
}

/** 내 일정은 회색으로만: 색이 종류와 섞이지 않게 */
export function MineLayer() {
  const { days } = useTrip()
  const map = useTripMap()
  if (!map) return null
  return days.map((day, d) => {
    const points = [...day.items]
      .sort((a, b) => a.position - b.position)
      .flatMap((i) => (i.lat !== null && i.lng !== null ? [{ id: i.id, title: i.title, lat: i.lat, lng: i.lng }] : []))
    return (
      <span key={day.id}>
        {points.length > 1 && (
          <Polyline
            path={points.map(({ lat, lng }) => ({ lat, lng }))}
            strokeOpacity={0}
            clickable={false}
            icons={[{ icon: { path: 'M 0,-1 0,1', strokeColor: '#8b96a1', strokeOpacity: 1, strokeWeight: 3, scale: 3 }, offset: '0', repeat: '12px' }]}
          />
        )}
        {points.map((p) => (
          <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={`내 일정, ${d + 1}일차, ${p.title}`} zIndex={1} clickable={false} {...COMMON}>
            <span className="grid size-4.75 place-items-center rounded-full border-[1.5px] border-[#6b7782] bg-paper text-13 leading-none text-ink-2">{d + 1}</span>
          </AdvancedMarker>
        ))}
      </span>
    )
  })
}

const SIDE: Record<Side, (r: number) => { className: string; style: CSSProperties }> = {
  right: (r) => ({ className: 'top-1/2 -translate-y-1/2', style: { left: `calc(50% + ${r + 4}px)` } }),
  left: (r) => ({ className: 'top-1/2 -translate-y-1/2', style: { right: `calc(50% + ${r + 4}px)` } }),
  below: (r) => ({ className: 'left-1/2 -translate-x-1/2', style: { top: `calc(50% + ${r + 2}px)` } }),
  above: (r) => ({ className: 'left-1/2 -translate-x-1/2', style: { bottom: `calc(50% + ${r + 1}px)` } }),
}

export function MarkLayer({ items, center, radius, selected, onSelect, pressRef }: {
  /** 위치 있는 곳과 없는 곳이 섞여 와도 된다 */
  items: Item[]
  center: Point | null
  /** 반경 글자를 놓을 원 */
  radius?: Circle | null
  selected: string | null
  onSelect?: (key: string) => void
  /** 가운데 표시처럼 이 층 밖의 표식이 눌렸을 때도 같은 판단을 쓰도록 넘겨주는 자리 */
  pressRef?: RefObject<((own: string) => void) | null>
}) {
  const map = useTripMap()
  const view = useView()
  const font = useLabelFont()
  // 원에 걸친 곳은 중심이 화면 안에 있을 때만 그린다.
  const located = useMemo(
    () =>
      items.flatMap((i) =>
        i.lat !== null && i.lng !== null && (!i.spanning || i.key === selected || (view && onScreen(view, i.lat, i.lng)))
          ? [{ ...i, lat: i.lat, lng: i.lng }]
          : [],
      ),
    [items, selected, view],
  )
  const tagSpots = useMemo(() => (radius ? TAG_ANGLES.map((a) => onCircle(radius, a)) : []), [radius])
  const layout = useMemo(
    () =>
      view &&
      layoutMarkers(
        located.map((i) => ({ key: i.key, name: i.name, lat: i.lat, lng: i.lng, rank: i.rank, saved: !!i.saved })),
        view.zoom,
        // 가운데 표시가 없으면 멀리 둔다.
        center ?? { lat: 0, lng: 0 },
        selected,
        textWidth,
        view,
        tagSpots,
      ),
    // 글꼴이 늦게 오면 이름표 폭을 다시 잰다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [located, view, center, selected, tagSpots, font],
  )
  const pressed = usePress()
  /** 눌린 상자의 주인(`own`)이 아니라 누른 자리에서 가장 가까운 표식을 고른다. 글쇠로 눌렀으면 주인 그대로. */
  const press = (own: string) => {
    if (!map || !layout || !onSelect) return
    const div = map.getDiv()
    const frame = div.getBoundingClientRect()
    const zoom = map.getZoom() ?? 13
    const mid = map.getCenter()
    const p = pressed()
    if (p?.dragged) return
    let id: string | null = own
    if (p && mid) {
      const c = project({ lat: mid.lat(), lng: mid.lng() }, zoom)
      const spot = (tid: string, at: Point, small?: boolean): Target => {
        const q = project(at, zoom)
        return { id: tid, x: q.x - c.x + frame.width / 2, y: q.y - c.y + frame.height / 2, small }
      }
      const spots = new Map(items.flatMap((i) => (i.lat !== null && i.lng !== null ? [[i.key, { lat: i.lat, lng: i.lng }] as const] : [])))
      const targets = [
        ...layout.big.map((b) => spot(b.key, b.at)),
        ...layout.heaps.map((h, n) => spot(`heap:${n}`, h.at)),
        ...layout.small.map((key) => spot(key, spots.get(key)!, true)),
        ...(center && pressRef ? [spot('center', center)] : []),
      ]
      const labels = [...div.querySelectorAll<HTMLElement>('[data-label]')].map((el) => {
        const r = el.getBoundingClientRect()
        return { id: el.dataset.label!, box: [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top] as [number, number, number, number] }
      })
      id = nearestAt({ x: p.x - frame.left, y: p.y - frame.top }, targets, labels) ?? own
    }
    if (id === 'center') return
    if (!id.startsWith('heap:')) return onSelect(id)
    const h = layout.heaps[Number(id.slice(5))]
    if (!h) return
    map.panTo({ lat: h.lat, lng: h.lng })
    map.setZoom(zoom + 1)
  }
  useEffect(() => {
    if (pressRef) pressRef.current = press
  })
  if (!map || !layout) return null
  const byKey = new Map(located.map((i) => [i.key, i]))
  const title = (i: Item) => [i.name, i.kind.name, i.saved ? '담은 곳' : ''].filter(Boolean).join(', ')
  const tag = tagSpots[layout.tag]

  return (
    <>
      {radius && tag && (
        <AdvancedMarker position={tag} zIndex={50} clickable={false} {...COMMON}>
          <span className="grid h-6.5 place-items-center rounded-full bg-ink px-2.5 text-14 leading-none font-bold text-white" data-mark="radius">
            {radius.km}km
          </span>
        </AdvancedMarker>
      )}
      {layout.small.map((key) => {
        const i = byKey.get(key)!
        return (
          <AdvancedMarker key={key} position={{ lat: i.lat, lng: i.lng }} title={title(i)} zIndex={i.saved ? 12 : 10} onClick={onSelect && (() => press(key))} clickable={!!onSelect} {...COMMON}>
            <span className="grid size-9 place-items-center" data-mark="small">
              <PlaceMark icon={i.kind.icon} color={i.kind.color} size={i.saved ? 15 : 13} saved={!!i.saved} glyph={false} />
            </span>
          </AdvancedMarker>
        )
      })}
      {/* 비켜 그린 표식은 제자리에 점을 찍고 선으로 잇는다. 선은 모든 표식 아래에 깔리고 눌리지 않는다. */}
      {layout.big.map(({ key, dx, dy, at }) => {
        if (!dx && !dy) return null
        const i = byKey.get(key)!
        return (
          <Polyline
            key={key}
            path={[{ lat: i.lat, lng: i.lng }, at]}
            strokeColor="#14181d"
            strokeWeight={2}
            clickable={false}
            icons={[{ icon: { path: google.maps.SymbolPath.CIRCLE, scale: 3, fillColor: '#14181d', fillOpacity: 1, strokeOpacity: 0 }, offset: '0' }]}
          />
        )
      })}
      {layout.big.map(({ key, label, side, at: position }) => {
        const i = byKey.get(key)!
        const on = key === selected
        const tagAt = SIDE[side](on ? 27 : 15)
        return (
          <AdvancedMarker key={key} position={position} title={title(i)} zIndex={on ? 100 : i.saved ? 22 : 20} onClick={onSelect && (() => press(key))} clickable={!!onSelect} {...COMMON}>
            <span className="relative grid size-10 place-items-center" data-mark={on ? 'on' : 'big'}>
              {on && <span className="absolute size-13 rounded-full border-[2.5px] border-ink bg-paper" />}
              <span className="relative grid place-items-center">
                <PlaceMark icon={i.kind.icon} color={i.kind.color} size={on ? 40 : 28} saved={!!i.saved} />
              </span>
              {label && (
                <span
                  data-label={onSelect ? key : undefined}
                  className={cx('absolute text-13 leading-4.5 font-bold whitespace-nowrap text-ink', HALO, tagAt.className, onSelect ? 'cursor-pointer' : 'pointer-events-none')}
                  style={tagAt.style}
                >
                  {label}
                </span>
              )}
            </span>
          </AdvancedMarker>
        )
      })}
      {layout.heaps.map((h, n) => (
        <AdvancedMarker
          key={h.keys.join()}
          position={h.at}
          title={`${h.keys.length}곳 더, 누르면 크게 보여요`}
          zIndex={30}
          clickable={!!onSelect}
          onClick={onSelect && (() => press(`heap:${n}`))}
          {...COMMON}
        >
          <span className="grid h-8 min-w-8 place-items-center" data-mark="heap">
            <span className="grid h-6.5 place-items-center rounded-full border-2 border-ink bg-paper px-2 text-14 leading-none font-bold">+{h.keys.length}</span>
          </span>
        </AdvancedMarker>
      ))}
    </>
  )
}
