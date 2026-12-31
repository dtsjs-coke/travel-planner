/** `add`(value 날 id): 담아 둔 곳이 먼저 나오고, "OO 찾기"를 눌러야 구글에 묻는다. */
import { useState } from 'react'
import { createItem, deleteItem, type ItemCreateInput } from '../../../api/items'
import { toApiError } from '../../../api/client'
import { searchPlaces, type PlaceSearchResult } from '../../../api/places'
import { addSavedPlaceToDay } from '../../../api/savedPlaces'
import { Icon } from '../../../components/ui/Icon'
import { inputClass } from '../../../components/ui/inputClass'
import { Row, Rows } from '../../../components/ui/Row'
import { Sheet } from '../../../components/ui/Sheet'
import { Loading } from '../../../components/ui/Status'
import { useSwapLayer } from '../../../hooks/useBackLayer'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import { messageForError } from '../../../lib/errorMessages'
import { cut } from '../../../lib/korean'
import type { ItineraryItem } from '../../../types/models'
import type { SheetViewProps } from '../../shell/sheets'
import { usePlanLink } from '../../shell/mapContext'
import { useTrip, useTripSave } from '../../shell/tripContext'

const norm = (text: string) => text.normalize('NFKC').replace(/\s/g, '').toLowerCase()

export function AddSheet({ value, close }: SheetViewProps) {
  const { bundle, days, setDayIndex } = useTrip()
  const { save, blocked } = useTripSave()
  const { show, say } = useNotify()
  const swap = useSwapLayer()
  const link = usePlanLink()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ query: string; places: PlaceSearchResult[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const dayIndex = Math.max(0, days.findIndex((d) => d.id === Number(value)))
  const day = days[dayIndex]
  if (!day) return null

  const typed = query.trim()
  const searched = !!typed && found?.query === typed
  const saved = bundle.saved_places.filter((p) => !p.itinerary_items.length && norm(p.title).includes(norm(typed)))
  const inDay = (name: string) => day.items.some((i) => i.title === name)

  const add = async (name: string, work: () => Promise<ItineraryItem>) => {
    setBusy(true)
    const done = await save(work)
    setBusy(false)
    if (!done.ok) return
    const id = done.value.id
    close()
    setDayIndex(dayIndex)
    show({ text: `${cut(name)} 넣었어요`, undo: async () => (await save(() => deleteItem(id))).ok })
    setTimeout(() => {
      const list = link.get()
      if (list) list.pick(id)
      else document.getElementById(`stop-${id}`)?.scrollIntoView({ block: 'center' })
    }, 100)
  }
  const create = (input: ItemCreateInput) => void add(input.title, () => createItem(day.id, input))

  const search = async () => {
    if (!typed || blocked() || bundle.shared_edit) return
    setBusy(true)
    try {
      setFound({ query: typed, places: (await searchPlaces(typed)).slice(0, 7) })
    } catch (err) {
      say(messageForError(toApiError(err), '장소를 찾지 못했어요. 다시 해 주세요.'))
    }
    setBusy(false)
  }

  const plus = <Icon name="plus" size={20} className="text-ink-2" />
  return (
    <Sheet
      title="장소 추가"
      sub={`${dayIndex + 1}일차 ${longDate(day.date)} 맨 뒤에 넣어요`}
      dirty={!!typed}
      onSubmit={() => void search()}
    >
      <input
        aria-label="장소 이름"
        data-autofocus
        className={inputClass}
        maxLength={60}
        placeholder="장소 이름"
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="-mx-5 mt-2">
        {!typed && <Row icon="note" title="메모 넣기" sub="장소 사이에 짧은 글을 적어 둬요" onClick={() => swap('memoedit', `day:${day.id}`)} />}
        {!searched && saved.length > 0 && <p className="px-5 pt-2 text-14 font-bold text-ink-2">담아 둔 곳</p>}
        <Rows>
          {searched
            ? found.places.map((p) => (
                <Row
                  key={p.place_id}
                  title={<span className="break-words">{p.name}</span>}
                  sub={[p.category, inDay(p.name) ? '이 날에 이미 있어요' : p.formatted_address].filter(Boolean).join(', ')}
                  end={plus}
                  disabled={busy}
                  onClick={() =>
                    create({
                      source: 'google_places',
                      title: p.name,
                      place_id: p.place_id,
                      address: p.formatted_address,
                      lat: p.lat,
                      lng: p.lng,
                      place_category: p.category ?? undefined,
                      region_name: p.region ?? undefined,
                    })
                  }
                />
              ))
            : saved.map((p) => (
                <Row
                  key={p.id}
                  title={<span className="break-words">{p.title}</span>}
                  sub={[p.place_category, inDay(p.title) ? '이 날에 이미 있어요' : p.memo].filter(Boolean).join(', ')}
                  end={plus}
                  disabled={busy}
                  onClick={() => void add(p.title, () => addSavedPlaceToDay(p.id, day.id))}
                />
              ))}
          {searched && !found.places.length && <p className="px-5 py-3 text-14 text-ink-2">찾은 곳이 없어요. 다른 이름으로 찾거나 이름만 넣어 주세요.</p>}
          {!bundle.shared_edit && typed && !searched && !busy && <Row icon="search" title={`"${typed}" 찾기`} onClick={() => void search()} />}
          {busy && !searched && <Loading text="찾고 있어요" />}
          {typed && !saved.some((p) => norm(p.title) === norm(typed)) && (
            <Row title={`"${typed}" 이름만 넣기`} sub="위치는 나중에 정해도 돼요" end={plus} disabled={busy} onClick={() => create({ source: 'manual', title: typed })} />
          )}
          <Row icon="map" title={bundle.shared_edit ? '담은 곳에서 고르기' : '주변 명소에서 고르기'} sub={bundle.shared_edit ? undefined : '지도에서 가까운 곳을 찾아요'} onClick={() => swap('tab', 'find')} />
        </Rows>
      </div>
    </Sheet>
  )
}
