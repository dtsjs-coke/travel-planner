/** 주변 찾기 지도(8.4)와 위치 찍기(8.5). `Layer`는 `<Map>` 안, `Overlay`는 지도 위 HTML. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { AdvancedMarker, Circle, Polygon } from '@vis.gl/react-google-maps'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useAuth } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { project } from '../plan/mapMath'
import { useFitBounds, useTripMap } from '../shell/mapContext'
import { useTrip, useTripSave } from '../shell/tripContext'
import { COMMON, useZoom } from './mapCommon'
import { MarkLayer, MineLayer } from './marks'
import { distance, onCircle, placeKinds, savedItem, type Circle as Area, type Point } from './model'
import { RegionField } from './RegionField'
import { useRegDraft } from './regDraft'
import { useFind, useSelected } from './useFind'

/** 휴대폰은 위에 지역 칸이 떠 있다. 객체가 바뀌면 지도가 다시 맞춰지므로 상수로 둔다. */
const PAD_PHONE = { top: 60, bottom: 8, left: 8, right: 8 }
/** 동행: 지역 칸이 없고, 원이 아니라 표식이 가장자리에 온다. 아래는 구글 표시, 오른쪽은 확대 단추를 비킨다. */
const PAD_VIEW = { top: 36, bottom: 48, left: 36, right: 72 }
const PAD_DESKTOP = { top: 30, bottom: 40, left: 30, right: 30 }

const ringPath = (area: Area) => Array.from({ length: 64 }, (_, i) => onCircle(area, (i * 360) / 64))

export function FindLayer() {
  const map = useTripMap()
  const desktop = useIsDesktop()
  const find = useFind()
  const { item: selected, layer } = useSelected(find)
  const [drag, setDrag] = useState<Point | null>(null)
  const zoom = useZoom()
  const press = useRef<((own: string) => void) | null>(null)
  const viewer = useAuth().role === 'view'
  const { circle, fit } = find
  const area = useMemo(() => (circle && drag ? { ...drag, km: circle.km } : circle), [circle, drag])

  useFitBounds(
    circle
      ? [0, 90, 180, 270].map((d) => onCircle(circle, d))
      : viewer
        ? find.visible.flatMap((i) => (i.lat !== null && i.lng !== null ? [{ lat: i.lat, lng: i.lng }] : []))
        : [],
    `find:${circle ? circle.km : 0}:${fit}`,
    { padding: viewer ? PAD_VIEW : desktop ? PAD_DESKTOP : PAD_PHONE, label: viewer ? '담은 곳이 다 보이게' : '원이 다 보이게' },
  )

  // 지도의 빈 곳을 누르면 고른 곳을 거둔다.
  const { isOpen, close } = layer
  useEffect(() => {
    if (!map || !isOpen) return
    const listener = map.addListener('click', close)
    return () => listener.remove()
  }, [map, isOpen, close])

  // 고른 곳이 화면 밖이면 옮긴다.
  const at = selected && selected.lat !== null && selected.lng !== null ? `${selected.lat},${selected.lng}` : ''
  useEffect(() => {
    if (!map || !at) return
    const [lat, lng] = at.split(',').map(Number)
    if (map.getBounds() && !map.getBounds()!.contains({ lat, lng })) map.panTo({ lat, lng })
  }, [map, at])

  if (!map) return null

  return (
    <>
      {area && zoom >= 7 && (
        <Polygon paths={[box(area), ringPath(area)]} fillColor="#14181d" fillOpacity={0.13} strokeOpacity={0} clickable={false} />
      )}
      <MineLayer />
      {area && (
        <Circle center={{ lat: area.lat, lng: area.lng }} radius={area.km * 1000} strokeColor="#14181d" strokeWeight={3} strokeOpacity={find.busy ? 0.35 : 1} fillOpacity={0} clickable={false} />
      )}
      <MarkLayer items={find.visible} center={circle} radius={area} selected={selected?.key ?? null} onSelect={(key) => layer.open(key)} pressRef={press} />
      {area && (
        <AdvancedMarker
          position={{ lat: area.lat, lng: area.lng }}
          title="찾는 원의 가운데. 끌어서 옮겨요"
          draggable
          // 누를 일이 없어도 켜야 내용 위의 손가락을 받는다.
          clickable
          // 가까운 표식을 눌렀는데 이 상자가 받는 일이 있다.
          onClick={() => press.current?.('center')}
          zIndex={40}
          onDrag={(e) => e.latLng && setDrag({ lat: e.latLng.lat(), lng: e.latLng.lng() })}
          onDragEnd={(e) => {
            setDrag(null)
            if (e.latLng) find.patch({ center: { lat: e.latLng.lat(), lng: e.latLng.lng() }, label: '지도에서 고른 곳' })
          }}
          {...COMMON}
        >
          <span className="grid size-11 cursor-grab place-items-center" data-mark="center">
            <span className="grid size-5.5 place-items-center rounded-full border-[3px] border-ink bg-paper">
              <span className="size-2 rounded-full bg-ink" />
            </span>
          </span>
        </AdvancedMarker>
      )}
    </>
  )
}

/** 원 밖을 어둡게 하는 바깥 고리: 가운데에서 위아래 양옆 8도. 원 고리(`ringPath`)와 도는 방향이 반대여야 속이 뚫린다. */
function box({ lat, lng }: Point) {
  const s = Math.max(-80, lat - 8)
  const n = Math.min(80, lat + 8)
  return [{ lat: s, lng: lng - 8 }, { lat: s, lng: lng + 8 }, { lat: n, lng: lng + 8 }, { lat: n, lng: lng - 8 }]
}

export function FindOverlay() {
  const desktop = useIsDesktop()
  const map = useTripMap()
  const find = useFind()
  const { circle } = find
  // 끌기만 해서는 새로 찾지 않는다(호출 비용). 많이 옮기면 단추를 띄운다.
  const here = circle ? `${circle.lat},${circle.lng}` : ''
  const [moved, setMoved] = useState<{ from: string; to: Point } | null>(null)
  useEffect(() => {
    if (!map || !here) return
    const [lat, lng] = here.split(',').map(Number)
    const listener = map.addListener('dragend', () => {
      const center = map.getCenter()
      if (!center) return
      const zoom = map.getZoom() ?? 13
      const to = { lat: center.lat(), lng: center.lng() }
      const a = project(to, zoom)
      const b = project({ lat, lng }, zoom)
      const { clientWidth: w, clientHeight: h } = map.getDiv()
      setMoved(Math.hypot(a.x - b.x, a.y - b.y) > Math.min(w, h) * 0.3 ? { from: here, to } : null)
    })
    return () => listener.remove()
  }, [map, here])

  const to = moved && moved.from === here && circle && distance(circle, moved.to) > 50 ? moved.to : null
  const again = find.searched && find.widened
  const button = find.canSearch && !find.busy && circle ? (to ? 'move' : again ? 'again' : null) : null

  const searchHere = () => {
    if (!circle) return
    const c = map?.getCenter()
    if (to && c) {
      setMoved(null)
      find.setArea('지도에서 고른 곳', { lat: c.lat(), lng: c.lng() })
    } else void find.search(circle)
  }

  const viewer = useAuth().role === 'view'
  return (
    <>
      {!desktop && !viewer && (
        <div data-map-cover className="absolute inset-x-2.5 top-2.5 z-3">
          <RegionField floating />
        </div>
      )}
      {button && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 z-2 flex justify-center px-3">
          <button type="button" data-map-cover onClick={searchHere} className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 text-14 font-bold shadow-float">
            <Icon name="search" size={18} />
            {button === 'move' ? '이 주변에서 찾기' : '이 원 안에서 다시 찾기'}
          </button>
        </div>
      )}
    </>
  )
}

/** 위치를 찍는 동안에는 내 일정과 담은 곳을 그대로 보인다. */
export function PickLayer() {
  const { bundle } = useTrip()
  const items = useMemo(() => {
    const kinds = placeKinds(bundle.choices)
    return bundle.saved_places.map((p) => savedItem(p, kinds))
  }, [bundle.saved_places, bundle.choices])
  return (
    <>
      <MineLayer />
      <MarkLayer items={items} center={null} selected={null} />
    </>
  )
}

export function PickOverlay() {
  const pick = useBackLayer('pick')
  const map = useTripMap()
  const { blocked } = useTripSave()
  const [draft, setDraft] = useRegDraft()
  const [start] = useState(() => (draft && draft.lat !== null && draft.lng !== null ? { lat: draft.lat, lng: draft.lng } : null))
  useEffect(() => {
    if (!map || !start) return
    map.setCenter(start)
    map.setZoom(16)
  }, [map, start])

  const confirm = () => {
    const c = map?.getCenter()
    if (!c || blocked()) return
    setDraft((d) => d && { ...d, lat: c.lat(), lng: c.lng(), locSay: '지도에서 찍은 위치예요', picked: true, say: '' })
    pick.close()
  }

  return (
    <>
      <p className="absolute inset-x-2.5 top-2.5 z-3 rounded-ctl border-[1.5px] border-ink bg-paper px-3.5 py-2.5 text-center font-bold shadow-float">
        {map ? '지도를 밀어서 핀 끝을 맞춰 주세요' : '지도가 없어 위치를 찍을 수 없어요'}
      </p>
      {map && (
        <svg className="pointer-events-none absolute top-1/2 left-1/2 z-2 -translate-x-1/2 -translate-y-full" width={26} height={32} viewBox="0 0 44 54" aria-hidden="true">
          <path d="M22 53C10 38 4 30 4 21a18 18 0 0 1 36 0c0 9-6 17-18 32z" fill="#14181d" stroke="#fff" strokeWidth={3.5} />
          <circle cx="22" cy="21" r="7" fill="#fff" />
        </svg>
      )}
      <div className="absolute inset-x-2.5 bottom-8 z-3 mx-auto grid max-w-120 grid-cols-[2fr_3fr] gap-2">
        <Button onClick={pick.close}>그만두기</Button>
        <Button variant="primary" disabled={!map} onClick={confirm}>여기로 정하기</Button>
      </div>
    </>
  )
}
