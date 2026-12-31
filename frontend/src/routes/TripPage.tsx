/**
 * 새 여행 화면의 뼈대. 묶음을 한 번 부르고 머리, 띠, 본문, 탭, 지도, 시트를 놓는다.
 * 탭 내용은 `features/<묶음>`에 있다. 묶음 담당은 이 파일을 고치지 않는다.
 */
import { useCallback, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { cx } from '../components/ui/cx'
import { FindLayer, FindOverlay, PickLayer, PickOverlay } from '../features/find/FindMap'
import { FindPanel } from '../features/find/FindPanel'
import { PhonePlan } from '../features/plan/PhonePlan'
import { PlanPane } from '../features/plan/PlanPane'
import { RouteCard, RouteLayer, RouteOverlay, RouteTop } from '../features/plan/RouteMap'
import { usePhoneMap } from '../features/plan/usePhoneMap'
import { PrepPane } from '../features/prep/PrepPane'
import { useUnseenCount } from '../features/prep/unseen'
import { CopyBanner, CopyGate } from '../features/shell/CopyGate'
import { createPlanLink, MapContext, type MapValue } from '../features/shell/mapContext'
import type { TripEntryState } from '../features/shell/openTrip'
import { paths } from '../features/shell/paths'
import { SheetHost } from '../features/shell/SheetHost'
import { TripContext, TripStateContext, type TripTab, type TripValue } from '../features/shell/tripContext'
import { TripMap } from '../features/shell/TripMap'
import { TripHeader, TripTabs } from '../features/shell/TripPageLayout'
import { useAskWho } from '../features/shell/useAskWho'
import { SpendPane } from '../features/spend/SpendPane'
import { SharedTripEditor, useAuth } from '../context/AuthContext'
import { NotifyProvider } from '../features/shell/NotifyProvider'
import { useLayers, useTripTabLayer } from '../hooks/useBackLayer'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useTripBundle, type CopyAwareResult } from '../hooks/useTripBundle'
import { useWhoAmI } from '../hooks/useWhoAmI'
import { tripStatus } from '../lib/travelCalc'
import type { TripBundle } from '../types/models'

export default function TripPage() {
  const tripId = Number(useParams().tripId)
  if (!Number.isInteger(tripId) || tripId <= 0) return <Navigate to={paths.list} replace />
  return <Loader key={tripId} tripId={tripId} />
}

function Loader({ tripId }: { tripId: number }) {
  const result = useTripBundle(tripId)
  const auth = useAuth()
  return (
    <CopyGate result={result}>
      {(bundle) => auth.role === 'view' && result.source === 'server' && bundle.shared_edit ? (
        <SharedTripEditor>
          <NotifyProvider key={String(bundle.expenses_hidden)}>
            <Screen bundle={bundle} result={{ ...result, readOnly: !auth.online || auth.status !== 'authorized' }} />
          </NotifyProvider>
        </SharedTripEditor>
      ) : <Screen bundle={bundle} result={result} />}
    </CopyGate>
  )
}

function initialCenter(bundle: TripBundle) {
  const all = [...bundle.days.flatMap((d) => d.items), ...bundle.saved_places]
  for (const p of all) if (p.lat !== null && p.lng !== null) return { lat: p.lat, lng: p.lng }
  return null
}

function Screen({ bundle, result }: { bundle: TripBundle; result: CopyAwareResult<TripBundle> }) {
  const desktop = useIsDesktop()
  const { online } = useAuth()
  const layers = useLayers()
  const [rawTab, setTab] = useTripTabLayer<TripTab>('plan')
  // 지출을 가린 동행은 지출 탭을 보다가도 일정으로 간다. 없어진 탭(옛 "지도")도 일정이다.
  const tab: TripTab = rawTab === 'find' || rawTab === 'prep' || (rawTab === 'spend' && !bundle.expenses_hidden) ? rawTab : 'plan'

  const [values, setValues] = useState<Record<string, unknown>>({})
  const store = useMemo(() => ({ values, setValues }), [values])

  const days = useMemo(() => [...bundle.days].sort((a, b) => a.date.localeCompare(b.date)), [bundle.days])
  const status = tripStatus(bundle.trip)
  const todayIndex = status.phase === 'ongoing' ? status.dayNumber - 1 : -1
  const entry = useLocation().state as TripEntryState | null
  const [pickedDay, setDayIndex] = useState<number | null>(entry?.day ?? null)
  const dayIndex = pickedDay === null || pickedDay >= days.length ? Math.max(0, todayIndex) : pickedDay
  const me = useWhoAmI(bundle.people)
  useAskWho(bundle.people, !result.readOnly)
  const unseen = useUnseenCount(bundle)

  const trip: TripValue = { tripId: bundle.trip.id, bundle, result, days, todayIndex, status, dayIndex, setDayIndex, tab, setTab, me }

  const view = layers.some((l) => l.name === 'pick') ? 'pick' : tab
  const listOpen = view === 'find' && !desktop && layers.some((l) => l.name === 'find-list')
  const [map, setMap] = useState<google.maps.Map | null>(null)
  const [mapFailed, setMapFailed] = useState(false)
  // 휴대폰의 일정은 목록 위에 지도를 둔다. 보여 줄 위치가 없거나 지도를 부를 수 없으면 목록만.
  const phone = usePhoneMap()
  const mapBox = useRef<HTMLDivElement>(null)
  const phonePlan = view === 'plan' && !desktop
  const mapReady =
    !mapFailed && (online || !!map) && days.some((d) => d.items.some((i) => i.lat !== null)) && !layers.some((l) => l.name === 'reorder')
  const phoneMap = phonePlan && mapReady && (phone.drag ?? phone.size) > 0
  const mapShown = view === 'pick' || (view === 'find' && !listOpen) || (view === 'plan' && desktop) || phoneMap
  const split = desktop && (view === 'plan' || view === 'find')
  // 지도는 처음 보일 때 만들고, 그 뒤로는 지우지 않고 가린다(여는 횟수가 요금이다).
  const [mapSeen, setMapSeen] = useState(mapShown)
  if (mapShown && !mapSeen) setMapSeen(true)

  const [fit, setFit] = useState<{ run: () => void; label: string } | null>(null)
  const onMap = useCallback((m: google.maps.Map | null) => setMap(m), [])
  const [link] = useState(createPlanLink)
  const mapValue = useMemo<MapValue>(() => ({ map, setFit, link }), [map, link])
  const [center] = useState(() => initialCenter(bundle))

  const route = view === 'plan'
  const whole = 'md:col-span-2 md:col-start-1 md:row-start-1'
  const side = 'md:col-start-1 md:row-start-1 md:border-r md:border-line'

  return (
    <TripContext value={trip}>
      <TripStateContext value={store}>
        <MapContext value={mapValue}>
          <div className="flex h-dvh flex-col overflow-hidden bg-paper md:grid md:grid-cols-[440px_minmax(0,1fr)] md:grid-rows-[68px_auto_minmax(0,1fr)]">
            <TripHeader />
            <div className="shrink-0 md:col-span-2 md:row-start-2">
              <CopyBanner result={result} />
            </div>
            <main className="relative flex min-h-0 flex-1 flex-col md:col-span-2 md:row-start-3 md:grid md:grid-cols-[440px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
              {view === 'plan' && desktop && (
                <div key="plan" className={cx('flex min-h-0 min-w-0 flex-1 flex-col', side)}>
                  <PlanPane />
                </div>
              )}
              {phonePlan && days.length > 0 && <RouteTop key="dates" />}
              {(view === 'prep' || view === 'spend') && (
                <div key={view} className={cx('flex min-h-0 min-w-0 flex-1 flex-col', whole)}>
                  {view === 'prep' ? <PrepPane /> : <SpendPane />}
                </div>
              )}

              {mapSeen && (
                <div
                  key="map"
                  ref={mapBox}
                  inert={!mapShown}
                  style={phoneMap && phone.drag !== null ? { height: phone.drag } : undefined}
                  className={cx(
                    mapShown ? cx('relative min-h-0 min-w-0', phoneMap && phone.drag !== null ? 'shrink-0' : 'flex-1') : 'pointer-events-none invisible absolute inset-0 -z-10',
                    mapShown && split && 'md:col-start-2 md:row-start-1',
                    mapShown && view === 'pick' && whole,
                  )}
                >
                  <TripMap
                    onMap={onMap}
                    fit={fit}
                    initialCenter={center}
                    satellite={route}
                    compact={phonePlan}
                    onFail={() => setMapFailed(true)}
                    controlsClass={view === 'pick' ? 'top-17.5' : view === 'find' && !desktop ? 'top-16.5' : 'top-2.5'}
                    layer={view === 'pick' ? <PickLayer /> : view === 'find' ? <FindLayer /> : route ? <RouteLayer /> : null}
                    overlay={
                      view === 'pick' ? (
                        <PickOverlay />
                      ) : view === 'find' ? (
                        <FindOverlay />
                      ) : route ? (
                        <>
                          <RouteOverlay />
                          {/* PC의 장소 카드는 구글 로고를 가리지 않게 32px 띄운다. */}
                          {desktop && (
                            <div className="absolute bottom-8 left-3 z-2 w-[min(440px,calc(100%-24px))]">
                              <RouteCard />
                            </div>
                          )}
                        </>
                      ) : null
                    }
                  />
                </div>
              )}

              {phonePlan && <PhonePlan key="phone" phone={phone} mapOn={phoneMap} mapReady={mapReady} mapBox={mapBox} fit={fit} />}
              {view === 'find' && (
                <div
                  key="find"
                  className={cx('flex min-h-0 min-w-0 flex-col', desktop ? side : listOpen ? 'flex-1' : 'max-h-[70%] shrink-0')}
                >
                  <FindPanel />
                </div>
              )}
            </main>
            <TripTabs unseen={unseen} />
          </div>
          <SheetHost />
        </MapContext>
      </TripStateContext>
    </TripContext>
  )
}
