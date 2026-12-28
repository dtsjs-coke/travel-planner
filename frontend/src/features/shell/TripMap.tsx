import { APIProvider, Map, useMap } from '@vis.gl/react-google-maps'
import { use, useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../../components/ui/Icon'
import { cx } from '../../components/ui/cx'
import { MapContext } from './mapContext'
import type { LatLng } from './mapTypes'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY
const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID'
const SEOUL = { lat: 37.5665, lng: 126.978 }

function Bridge({ onMap }: { onMap: (map: google.maps.Map | null) => void }) {
  const map = useMap()
  useEffect(() => {
    onMap(map)
    return () => onMap(null)
  }, [map, onMap])
  return null
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-[#eef1f0] p-6 text-center text-14 text-ink-2">
      <p className="max-w-60">{children}</p>
    </div>
  )
}

function MapControls({ fit, satellite, compact, className }: { fit: { run: () => void; label: string } | null; satellite: boolean; compact?: boolean; className: string }) {
  const { map, link } = use(MapContext) ?? {}
  const [aerial, setAerial] = useState(false)
  useEffect(() => {
    map?.setMapTypeId(satellite && aerial ? 'hybrid' : 'roadmap')
  }, [map, satellite, aerial])
  if (!map) return null
  const button = 'grid size-11 place-items-center focus-visible:-outline-offset-4'
  return (
    <div className={cx('absolute right-2.5 z-2 grid divide-y divide-line overflow-hidden rounded-ctl border-[1.5px] border-ink bg-paper shadow-float', className)}>
      <button type="button" aria-label="크게 보기" className={cx(button, compact && 'short:hidden')} onClick={() => map.setZoom((map.getZoom() ?? 12) + 1)}>
        <Icon name="plus" size={20} />
      </button>
      <button type="button" aria-label="작게 보기" className={cx(button, compact && 'short:hidden')} onClick={() => map.setZoom((map.getZoom() ?? 12) - 1)}>
        <Icon name="minus" size={20} />
      </button>
      {fit && (
        <button type="button" aria-label={fit.label} title={fit.label} className={cx(button, !compact && 'tiny:hidden')} onClick={() => {
          fit.run()
          link?.get()?.fitted()
        }}>
          <Icon name="fit" size={20} />
        </button>
      )}
      {satellite && (
        <button type="button" aria-pressed={aerial} className={cx(button, 'text-13 font-bold aria-pressed:bg-ink aria-pressed:text-white')} onClick={() => setAerial((v) => !v)}>
          위성
        </button>
      )}
    </div>
  )
}

interface Props {
  onMap: (map: google.maps.Map | null) => void
  fit: { run: () => void; label: string } | null
  initialCenter: LatLng | null
  /** 위성 사진 전환(일정에서만) */
  satellite: boolean
  controlsClass: string
  /** 낮은 지도(휴대폰에서 목록과 반반): 작은 화면에서는 확대 단추를 뺀다(두 손가락으로 된다) */
  compact?: boolean
  /** 지도를 쓸 수 없다(키가 없거나 불러오지 못함) */
  onFail?: () => void
  /** 지도 안에 그리는 층 */
  layer: ReactNode
  /** 지도 위에 얹는 HTML */
  overlay: ReactNode
}

export function TripMap({ onMap, fit, initialCenter, satellite, controlsClass, compact, onFail, layer, overlay }: Props) {
  const [failed, setFailed] = useState(!API_KEY)
  const tell = useRef(onFail)
  useEffect(() => {
    if (failed) tell.current?.()
  }, [failed])

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#eef1f0]">
      {!API_KEY ? (
        <Notice>지도 키가 없어 지도를 보여 줄 수 없어요. 일정과 목록은 그대로 쓸 수 있어요.</Notice>
      ) : failed ? (
        <Notice>지도를 불러오지 못했어요. 일정과 목록은 그대로 쓸 수 있어요.</Notice>
      ) : (
        <APIProvider apiKey={API_KEY} language="ko" onError={() => setFailed(true)}>
          <Map
            mapId={MAP_ID}
            defaultCenter={initialCenter ?? SEOUL}
            defaultZoom={initialCenter ? 13 : 4}
            disableDefaultUI
            // 벡터라야 겹치는 구글 글자와 가게 그림이 숨는다. 안 되는 기기는 구글이 래스터로 돌린다.
            renderingType="VECTOR"
            tiltInteractionEnabled={false}
            headingInteractionEnabled={false}
            clickableIcons={false}
            gestureHandling="greedy"
            style={{ width: '100%', height: '100%' }}
          >
            <Bridge onMap={onMap} />
            {layer}
          </Map>
        </APIProvider>
      )}
      <MapControls fit={fit} satellite={satellite} compact={compact} className={controlsClass} />
      {overlay}
    </div>
  )
}
