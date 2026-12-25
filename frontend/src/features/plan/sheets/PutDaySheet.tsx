/** `putday`(value는 `putDayValue`): 며칠째에 갈지 고르면 가장 덜 돌아가는 자리에 넣는다. */
import { useState } from 'react'
import { createItem, deleteItem } from '../../../api/items'
import { addSavedPlaceToDay } from '../../../api/savedPlaces'
import { Row, Rows } from '../../../components/ui/Row'
import { Sheet } from '../../../components/ui/Sheet'
import { DayNo } from '../../../components/ui/Tags'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import { dayColor } from '../../../lib/dayColors'
import { cut } from '../../../lib/korean'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import type { PutDayValue, PutPlace } from '../putday'
import { bestSpot, byPosition } from '../stops'

function parse(value: string | undefined): PutDayValue | null {
  try {
    return value ? (JSON.parse(value) as PutDayValue) : null
  } catch {
    return null
  }
}

export function PutDaySheet({ value, close }: SheetViewProps) {
  const { bundle, days, setDayIndex, setTab } = useTrip()
  const { save, locked } = useTripSave()
  const { show } = useNotify()
  const [busy, setBusy] = useState(false)
  const data = parse(value)
  const saved = data && 'savedId' in data ? bundle.saved_places.find((p) => p.id === data.savedId) : undefined
  const place: PutPlace | undefined = saved
    ? { place_id: saved.place_id, name: saved.title, address: saved.address, lat: saved.lat, lng: saved.lng, type_label: saved.place_category, region: saved.region_name }
    : data && 'place' in data
      ? data.place
      : undefined

  if (!place) {
    return (
      <Sheet title="며칠째에 갈까요?">
        <p className="text-ink-2">담은 곳에서 지워진 장소예요.</p>
      </Sheet>
    )
  }
  const rows = days.map((day, i) => {
    const items = byPosition(day.items)
    return { day, i, items, spot: bestSpot(items, place) }
  })
  const nearest = Math.min(...rows.map((r) => r.spot.near ?? Infinity))

  const put = async ({ day, i, items, spot }: (typeof rows)[number]) => {
    setBusy(true)
    const done = await save(() =>
      saved
        ? addSavedPlaceToDay(saved.id, day.id, spot.at)
        : createItem(day.id, {
            source: 'google_places',
            title: place.name,
            place_id: place.place_id ?? undefined,
            address: place.address ?? undefined,
            lat: place.lat ?? undefined,
            lng: place.lng ?? undefined,
            place_category: place.type_label ?? undefined,
            region_name: place.region ?? undefined,
            position: spot.at,
          }),
    )
    setBusy(false)
    if (!done.ok) return
    const id = done.value.id
    const before = items[spot.at - 1]
    close()
    show({
      text: `${i + 1}일차${before ? ` ${cut(before.title, 8)} 다음` : ''}에 넣었어요`,
      undo: async () => (await save(() => deleteItem(id))).ok,
      action: {
        label: '일정 보기',
        onClick: () => {
          setDayIndex(i)
          setTab('plan')
        },
      },
    })
  }

  return (
    <Sheet title="며칠째에 갈까요?" sub={<span className="break-words">{place.name}</span>}>
      {rows.length ? (
        <Rows className="-mx-5">
          {rows.map((r) => (
            <Row
              key={r.day.id}
              data-autofocus={r.i === 0 || undefined}
              icon={<DayNo no={r.i + 1} color={dayColor(r.i)} />}
              title={longDate(r.day.date)}
              sub={r.spot.say}
              end={r.spot.near !== null && r.spot.near === nearest ? <em className="shrink-0 text-13 font-bold not-italic">가장 가까워요</em> : null}
              disabled={busy}
              locked={locked}
              onClick={() => void put(r)}
            />
          ))}
        </Rows>
      ) : (
        <p className="text-ink-2">여행 날짜를 먼저 정해 주세요.</p>
      )}
    </Sheet>
  )
}
