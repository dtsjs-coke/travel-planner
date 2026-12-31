/**
 * `stopfix`(value 장소 id): 이름, 종류, 위치 고치기. 바뀐 칸만 보낸다.
 * 적던 값은 직접 등록과 같은 `useRegDraft`에 둔다. "지도에서 찍기"(`pick`)를 그대로 쓰고,
 * 지도를 보고 돌아와도 값이 남는다.
 */
import { useState } from 'react'
import { toApiError } from '../../../api/client'
import { updateItem, type ItemUpdateInput } from '../../../api/items'
import { searchPlaces, type PlaceSearchResult } from '../../../api/places'
import { Button, Spinner } from '../../../components/ui/Button'
import { cx } from '../../../components/ui/cx'
import { Icon } from '../../../components/ui/Icon'
import { inputClass } from '../../../components/ui/inputClass'
import { Sheet } from '../../../components/ui/Sheet'
import { useBackLayer } from '../../../hooks/useBackLayer'
import { useNotify } from '../../../hooks/useNotify'
import { messageForError } from '../../../lib/errorMessages'
import { cut } from '../../../lib/korean'
import type { ItineraryItem } from '../../../types/models'
import { useRegDraft, type RegDraft } from '../../find/regDraft'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { findItem } from '../stops'

export function StopFixSheet({ value, close }: SheetViewProps) {
  const { days } = useTrip()
  const found = findItem(days, Number(value))
  if (!found) {
    return (
      <Sheet title="장소 고치기">
        <p className="text-ink-2">지워졌거나 옮긴 장소예요.</p>
      </Sheet>
    )
  }
  return <Form key={found.item.id} item={found.item} close={close} />
}

function initial(item: ItineraryItem): RegDraft {
  return {
    target: `item:${item.id}`,
    name: item.title,
    categoryId: 0,
    lat: item.lat,
    lng: item.lng,
    locSay: item.lat !== null ? (item.address ?? '위치가 있어요') : '',
    placeId: item.place_id,
    address: item.address,
    typeLabel: item.place_category,
    region: item.region_name,
    url: '',
    memo: '',
    settled: item.title,
    picked: false,
    say: '',
    reading: false,
    candidates: [],
    opened: { name: item.title, typeLabel: item.place_category, lat: item.lat, lng: item.lng },
  }
}

function Form({ item, close }: { item: ItineraryItem; close: () => void }) {
  const { blocked, save, locked } = useTripSave()
  const { bundle } = useTrip()
  const { show, say, clearUndo } = useNotify()
  const pick = useBackLayer('pick')
  const [stored, setStored] = useRegDraft()
  const [first] = useState(() => initial(item))
  const draft = stored?.target === first.target ? stored : first
  const update = (patch: Partial<RegDraft>) => setStored((d) => ({ ...(d?.target === first.target ? d : first), ...patch }))

  const [query, setQuery] = useState(item.title)
  const [found, setFound] = useState<PlaceSearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const opened = draft.opened ?? first
  const moved = draft.lat !== opened.lat || draft.lng !== opened.lng
  const type = (draft.typeLabel ?? '').trim() || null

  const lookup = async () => {
    const text = query.trim()
    if (!text || searching || blocked()) return
    setSearching(true)
    try {
      setFound((await searchPlaces(text)).slice(0, 5))
    } catch (err) {
      say(messageForError(toApiError(err), '장소를 찾지 못했어요. 다시 해 주세요.'))
    }
    setSearching(false)
  }

  const choose = (p: PlaceSearchResult) => {
    update({ placeId: p.place_id, address: p.formatted_address, region: p.region, typeLabel: p.category ?? draft.typeLabel, lat: p.lat, lng: p.lng, locSay: `${cut(p.name)}, ${p.formatted_address}`, picked: false })
    setFound(null)
  }

  const toMap = () => {
    if (blocked()) return
    update({})
    clearUndo()
    pick.open()
  }

  const submit = async () => {
    if (sending || blocked()) return
    const title = draft.name.trim()
    if (!title) return setError('이름을 적어 주세요.')
    if ([...title].length > 150) return setError('이름은 150자까지 적을 수 있어요.')
    const patch: ItemUpdateInput = {}
    const before: ItemUpdateInput = {}
    const change = <K extends keyof ItemUpdateInput>(key: K, next: ItemUpdateInput[K], was: ItemUpdateInput[K]) => {
      if (next === was) return
      patch[key] = next
      before[key] = was
    }
    // 연 뒤에 내가 바꾼 칸만 보낸다. `item`은 그사이 남이 바꾼 값일 수 있다.
    if (title !== opened.name) change('title', title, item.title)
    if (type !== opened.typeLabel) change('place_category', type, item.place_category)
    if (moved) {
      // 예전 장소의 주소, 지역, 구글 장소 번호는 남기지 않는다. 지도에서 찍었으면 비운다.
      change('lat', draft.lat, item.lat)
      change('lng', draft.lng, item.lng)
      change('address', draft.picked ? null : draft.address, item.address)
      change('region_name', draft.picked ? null : draft.region, item.region_name)
      change('place_id', draft.picked ? null : draft.placeId, item.place_id)
    }
    if (!Object.keys(patch).length) return close()
    setSending(true)
    const done = await save(() => updateItem(item.id, patch))
    setSending(false)
    if (!done.ok) return
    close()
    show({ text: `${cut(title)} 고쳤어요`, undo: async () => (await save(() => updateItem(item.id, before))).ok })
  }

  const label = 'mt-4 mb-1.5 block text-14 font-bold'
  return (
    <Sheet
      title="장소 고치기"
      onSubmit={() => void submit()}
      unsaved={moved || draft.name !== opened.name || draft.typeLabel !== opened.typeLabel}
      footer={<Button type="submit" variant="primary" locked={locked} busy={sending}>저장</Button>}
    >
      <label className="mb-1.5 block text-14 font-bold" htmlFor="fix-name">이름</label>
      <input id="fix-name" className={inputClass} maxLength={150} autoComplete="off" value={draft.name} onChange={(e) => { update({ name: e.target.value }); setError('') }} />
      <label className={label} htmlFor="fix-type">종류</label>
      <input id="fix-type" className={inputClass} maxLength={50} autoComplete="off" placeholder="예: 박물관, 식당" value={draft.typeLabel ?? ''} onChange={(e) => update({ typeLabel: e.target.value })} />

      <p className={label}>위치</p>
      <div className={cx('flex min-h-13 items-center gap-2.5 rounded-ctl border-[1.5px] px-3.5 py-2 text-15 leading-snug', draft.lat !== null ? 'border-ink' : 'border-dashed border-field')}>
        <Icon name={draft.lat !== null ? 'check' : 'map'} />
        <span className="min-w-0 flex-1 break-words">{draft.lat !== null ? draft.locSay || '위치를 정했어요' : '아직 없어요.'}</span>
      </div>
      {!bundle.shared_edit && <div className="mt-2 flex gap-2">
        <input
          aria-label="위치를 찾을 이름"
          className={cx(inputClass, 'min-w-0 flex-1')}
          maxLength={60}
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            void lookup()
          }}
        />
        <Button className="shrink-0" locked={locked} onClick={() => void lookup()}>
          {searching ? <Spinner /> : <Icon name="search" size={20} />}
          찾기
        </Button>
      </div>}
      {found && (
        <ul className="divide-y divide-line">
          {found.map((p) => (
            <li key={p.place_id}>
              <button type="button" onClick={() => choose(p)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-ground focus-visible:-outline-offset-3">
                <span className="min-w-0 flex-1">
                  <b className="block break-words">{p.name}</b>
                  <small className="block text-13 text-ink-2">{[p.category, p.formatted_address].filter(Boolean).join(', ')}</small>
                </span>
                <Icon name="map" size={20} />
              </button>
            </li>
          ))}
          {!found.length && <li className="py-2 text-14 text-ink-2">찾은 곳이 없어요. 다른 이름으로 찾거나 지도에서 찍어 주세요.</li>}
        </ul>
      )}
      <Button wide icon="map" locked={locked} className="mt-2" onClick={toMap}>지도에서 찍기</Button>
      {error && <p role="alert" className="mt-2 text-14 text-red">{error}</p>}
    </Sheet>
  )
}
