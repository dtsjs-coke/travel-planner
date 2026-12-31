/** `reg`: 직접 등록, 담은 곳 고치기(6.7). 칸 하나에 이름이나 링크를 넣는다. */
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { toApiError } from '../../api/client'
import { resolveLink, searchPlaces, type PlaceSearchResult } from '../../api/places'
import { createSavedPlace, deleteSavedPlace, updateSavedPlace, type SavedPlacePatch } from '../../api/savedPlaces'
import { getTripBundle } from '../../api/trips'
import { Button, Spinner, TextButton } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { inputClass } from '../../components/ui/inputClass'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { messageForError } from '../../lib/errorMessages'
import { cut } from '../../lib/korean'
import type { SavedPlace } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { Clash } from '../prep/Clash'
import { changedKeys, clashKeys, GONE, orGone, pick as only } from '../prep/edits'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { otherKind, placeKinds } from './model'
import { useRegDraft, type RegDraft } from './regDraft'

const LINK = /https?:\/\/\S+/i
let requests = 0

export function RegSheet({ value, close }: SheetViewProps) {
  const { bundle } = useTrip()
  // 고치던 것은 처음 한 번만 찾는다. 지운 뒤에도 시트가 새로 만들어지지 않게.
  const [saved] = useState(() => bundle.saved_places.find((p) => String(p.id) === value))
  if (value && !saved) {
    return (
      <Sheet title="담은 곳 고치기">
        <p className="text-ink-2">담은 곳에서 지워진 장소예요.</p>
      </Sheet>
    )
  }
  return <Form saved={saved} close={close} />
}

const patchOf = (p: SavedPlace) => ({
  category_id: p.category_id,
  title: p.title,
  memo: p.memo,
  url: p.url,
  lat: p.lat,
  lng: p.lng,
  address: p.address,
}) satisfies SavedPlacePatch

const LABEL: Record<keyof SavedPlacePatch, string> = { category_id: '종류', title: '이름', memo: '메모', url: '링크', lat: '위치', lng: '위치', address: '주소' }

function initial(saved: SavedPlace | undefined, categoryId: number): RegDraft {
  return {
    target: saved ? String(saved.id) : 'new',
    name: saved?.title ?? '',
    categoryId: saved?.category_id ?? categoryId,
    lat: saved?.lat ?? null,
    lng: saved?.lng ?? null,
    locSay: saved && saved.lat !== null ? '위치가 있어요' : '',
    placeId: saved?.place_id ?? null,
    address: saved?.address ?? null,
    typeLabel: saved?.place_category ?? null,
    region: saved?.region_name ?? null,
    url: saved?.url ?? '',
    memo: saved?.memo ?? '',
    settled: saved?.title ?? '',
    picked: false,
    say: '',
    reading: false,
    candidates: [],
    base: saved && patchOf(saved),
  }
}

function Form({ saved, close }: { saved?: SavedPlace; close: () => void }) {
  const { tripId, bundle, me } = useTrip()
  const shared = bundle.shared_edit
  const { blocked, save, locked } = useTripSave()
  const { show, say, remove, clearUndo } = useNotify()
  const cands = useBackLayer('cands')
  const pick = useBackLayer('pick')
  const kindSheet = useBackLayer('kind')
  const kinds = placeKinds(bundle.choices)
  const [lastKind, setLastKind] = useTripState<number | null>('find.lastKind', null)
  const [stored, setStored] = useRegDraft()
  const [first] = useState(() => initial(saved, kinds.find((k) => k.id === lastKind)?.id ?? otherKind(kinds).id))
  const draft = stored?.target === first.target ? stored : first
  const update = (patch: Partial<RegDraft>) => setStored((d) => ({ ...(d?.target === first.target ? d : first), ...patch }))

  const [found, setFound] = useState<{ query: string; places: PlaceSearchResult[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [clash, setClash] = useState<{ keys: (keyof SavedPlacePatch)[]; place: SavedPlace } | null>(null)
  const [error, setError] = useState('')
  const sending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const typed = draft.name.trim()
  const gone = !!draft.gone
  const editing = gone ? undefined : saved
  const isLink = LINK.test(typed)
  const searched = !!found && found.query === typed

  const readLink = async (url: string) => {
    if (blocked()) return
    const mine = ++requests
    setError('')
    setFound(null)
    update({ url, name: '', say: '', reading: true, lat: null, lng: null, locSay: '', placeId: null, address: null, typeLabel: null, region: null, picked: false, candidates: [] })
    try {
      const link = await resolveLink(url)
      if (mine !== requests) return
      const located = link.lat !== null && link.lng !== null
      const note = located
        ? link.precision === 'view'
          ? '링크에 보이던 지도 가운데로 넣었어요. 맞는지 지도에서 확인해 주세요.'
          : '링크에서 위치를 찾았어요.'
        : link.candidates.length
          ? ''
          : '링크에 위치가 없어요. 이름을 확인하고 지도에서 찍어 주세요.'
      update({
        name: link.name ?? '',
        url: link.url || url,
        lat: located ? link.lat : null,
        lng: located ? link.lng : null,
        locSay: located ? '링크에서 찾은 위치예요' : '',
        candidates: link.candidates,
        settled: link.name ?? '',
        say: note,
        reading: false,
      })
      if (!located && link.candidates.length && mounted.current) cands.open()
    } catch (err) {
      if (mine !== requests) return
      const info = toApiError(err)
      update({
        reading: false,
        say: info.code === 'unsupported_link'
          ? '지도 링크가 아니라서 위치는 알 수 없어요. 링크는 저장해 둘게요. 이름을 적고 지도에서 찍어 주세요.'
          : `${messageForError(info, '링크를 확인하지 못했어요.')} 링크는 그대로 저장할 수 있어요.`,
      })
    }
  }

  const lookup = async () => {
    const url = typed.match(LINK)?.[0]
    if (url) return void readLink(url)
    if (!typed || searching || blocked()) return
    setSearching(true)
    try {
      const places = await searchPlaces(typed)
      setFound({ query: typed, places: places.slice(0, 5) })
    } catch (err) {
      say(messageForError(toApiError(err), '찾지 못했어요. 다시 해 주세요.'))
    } finally {
      setSearching(false)
    }
  }

  const choose = (p: PlaceSearchResult) => {
    update({ name: p.name, settled: p.name, placeId: p.place_id, address: p.formatted_address, typeLabel: p.category, region: p.region, lat: p.lat, lng: p.lng, locSay: `${cut(p.name)}의 위치예요`, picked: false, say: '' })
    setFound(null)
  }

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const url = e.clipboardData.getData('text').match(LINK)?.[0]
    if (!url || saved) return
    e.preventDefault()
    void readLink(url)
  }

  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || saved) return
    if (!isLink && (typed === draft.settled.trim() || searched)) return
    e.preventDefault()
    void lookup()
  }

  const toMap = () => {
    if (blocked()) return
    update({})
    // 알림이 "여기로 정하기"를 가리지 않게 거둔다.
    clearUndo()
    pick.open()
  }

  /** `base`는 고치기를 시작할 때의 값. "내 내용으로 저장"은 바뀐 칸의 기준을 옮겨서 부른다. */
  const submit = async (base = draft.base) => {
    if (sending.current || blocked()) return
    if (draft.reading) return say('링크를 읽고 있어요. 잠시 뒤에 다시 눌러 주세요.')
    const title = typed
    if (!title) return setError('이름을 적어 주세요.')
    if (shared && isLink) return setError('이름을 적고 링크는 아래 링크 칸에 넣어 주세요.')
    if (isLink) return setError('이름 칸에 링크가 있어요. "링크에서 위치 찾기"를 눌러 주세요.')
    if ([...title].length > 150) return setError('이름은 150자까지 적을 수 있어요.')
    const url = draft.url.trim() || null
    if (url && !/^https?:\/\//i.test(url)) return setError('링크는 http로 시작해야 해요.')
    const memo = draft.memo.trim() || null
    const at = { lat: draft.lat, lng: draft.lng }
    if (editing) {
      const from = { ...patchOf(editing), ...base }
      const mine = { category_id: draft.categoryId, title, memo, url, ...at, address: draft.picked ? null : from.address }
      let keys: (keyof SavedPlacePatch)[] = changedKeys(from, mine)
      if (!keys.length) return close()
      // 위도와 경도는 함께 보낸다.
      if (keys.includes('lat') || keys.includes('lng')) keys = [...new Set([...keys, 'lat' as const, 'lng' as const])]
      sending.current = true
      const done = await save(async () => {
        const latest = (await getTripBundle(tripId)).saved_places.find((p) => p.id === editing.id)
        if (!latest) return GONE
        const clashed = clashKeys(from, mine, patchOf(latest))
        if (clashed.length) return { clashed, latest }
        return orGone(updateSavedPlace(editing.id, only(mine, keys)))
      })
      sending.current = false
      if (!done.ok) return
      setClash(null)
      if (done.value === GONE) return update({ gone: true })
      if ('clashed' in done.value) return setClash({ keys: done.value.clashed, place: done.value.latest })
      const before = only(from, keys)
      if (mounted.current) close()
      show({ text: '고쳤어요', undo: async () => (await save(() => updateSavedPlace(editing.id, before))).ok })
      return
    }
    sending.current = true
    const placeId = draft.picked ? null : draft.placeId
    const done = await save(() =>
      createSavedPlace(tripId, {
        category_id: draft.categoryId,
        title,
        source: placeId ? 'google_places' : url ? 'link' : draft.picked ? 'map' : 'manual',
        place_id: placeId,
        address: draft.picked ? null : draft.address,
        place_category: draft.typeLabel,
        region_name: draft.region,
        ...at,
        url,
        memo,
        added_by_id: me.personId,
      }),
    )
    sending.current = false
    if (!done.ok) return
    if (bundle.saved_places.some((p) => p.id === done.value.id)) return setError('이미 담아 둔 곳이에요.')
    const id = done.value.id
    setLastKind(draft.categoryId)
    if (mounted.current) close()
    show({ text: `${cut(title)} 담았어요`, undo: async () => (await save(() => deleteSavedPlace(id))).ok })
  }

  const del = async () => {
    if (!saved || blocked()) return
    if ((await remove('saved_place', saved.id, saved.title)) && mounted.current) close()
  }

  /** 바뀐 칸의 기준을 최신 값으로. `take`면 내가 적던 값도 최신 값으로 바꾼다. */
  const settle = (take: boolean) => {
    const theirs = patchOf(clash!.place)
    const keys = clash!.keys.flatMap((k): (keyof SavedPlacePatch)[] => (k === 'lat' || k === 'lng' ? ['lat', 'lng'] : [k]))
    const base = { ...draft.base, ...only(theirs, keys) }
    update({ base })
    setClash(null)
    if (take) {
      const has = (k: keyof SavedPlacePatch) => keys.includes(k)
      update({
        base,
        ...(has('category_id') && { categoryId: theirs.category_id }),
        ...(has('title') && { name: theirs.title, settled: theirs.title }),
        ...(has('memo') && { memo: theirs.memo ?? '' }),
        ...(has('url') && { url: theirs.url ?? '' }),
        ...(has('lat') && { lat: theirs.lat, lng: theirs.lng, picked: false, locSay: '' }),
      })
    }
    return base
  }

  const was = saved && { ...patchOf(saved), ...draft.base }
  const unsaved =
    gone ||
    (was
      ? typed !== was.title || draft.memo.trim() !== (was.memo ?? '') || draft.url.trim() !== (was.url ?? '') || draft.categoryId !== was.category_id || draft.lat !== was.lat || draft.lng !== was.lng
      : !!(typed || draft.memo.trim() || draft.url.trim() || draft.lat !== null))

  const rowClass = 'flex min-h-12 w-full items-center gap-3 py-2 text-left hover:bg-ground focus-visible:-outline-offset-3'

  return (
    <Sheet
      title={editing ? '담은 곳 고치기' : '직접 등록'}
      sub={saved ? undefined : shared ? '장소 이름을 적고 필요하면 지도에서 위치를 찍어 주세요.' : '이름으로 찾거나, 웹에서 찾은 주소를 붙여 넣어요.'}
      onSubmit={() => void submit()}
      unsaved={unsaved}
      footer={
        <Button type="submit" variant="primary" locked={locked} disabled={draft.reading}>
          {gone ? '새로 담기' : saved ? '저장' : '담아 두기'}
        </Button>
      }
    >
      {gone && (
        <p role="alert" className="mb-3 rounded-ctl border-[1.5px] border-ink p-3 font-bold">
          담은 곳에서 지워진 장소예요. 적은 내용으로 새로 담을 수 있어요.
        </p>
      )}
      <label className={saved ? 'mb-1.5 block text-14 font-bold' : 'sr-only'} htmlFor="reg-name">{saved || shared ? '이름' : '이름이나 링크'}</label>
      <input
        id="reg-name"
        className={inputClass}
        maxLength={saved ? 150 : 2000}
        value={draft.name}
        placeholder={saved || shared ? '장소 이름' : '장소 이름 또는 링크 붙여넣기'}
        autoComplete="off"
        enterKeyHint={saved ? 'done' : 'search'}
        onPaste={shared ? undefined : onPaste}
        onKeyDown={shared ? undefined : onEnter}
        onChange={(e) => {
          update({ name: e.target.value })
          setError('')
        }}
      />
      {!shared && !saved && typed && !draft.reading && (isLink || (typed !== draft.settled.trim() && !searched)) && (
        <button type="button" onClick={() => void lookup()} className={cx(rowClass, 'font-bold')}>
          {searching ? <Spinner /> : <Icon name={isLink ? 'link' : 'search'} size={22} />}
          {isLink ? '링크에서 위치 찾기' : `"${cut(typed, 20)}" 찾기`}
        </button>
      )}
      {!saved && searched && (
        <ul className="divide-y divide-line">
          {found.places.map((p) => (
            <li key={p.place_id}>
              <button type="button" onClick={() => choose(p)} className={rowClass}>
                <span className="min-w-0 flex-1">
                  <b className="block break-words">{p.name}</b>
                  <small className="block text-13 text-ink-2">{[p.category, p.formatted_address].filter(Boolean).join(', ')}</small>
                </span>
                <Icon name="map" size={20} />
              </button>
            </li>
          ))}
          {!found.places.length && <li className="py-2 text-14 text-ink-2">찾은 곳이 없어요. 이름은 그대로 두고 지도에서 찍어 주세요.</li>}
        </ul>
      )}
      {draft.reading ? (
        <p role="status" className="mt-2 flex items-center gap-2 text-14"><Spinner />링크에서 위치를 찾고 있어요.</p>
      ) : (
        draft.say && <p role="status" className="mt-2 text-14">{draft.say}</p>
      )}
      {!draft.reading && draft.candidates.length > 0 && draft.lat === null && (
        <TextButton onClick={() => cands.open()}>후보 {draft.candidates.length}곳 다시 보기</TextButton>
      )}

      <p className="mt-4 mb-1.5 text-14 font-bold">종류</p>
      <div role="group" aria-label="종류" className="grid grid-cols-2 gap-1.5">
        {kinds.map((k) => (
          <Chip key={k.id} kind="toggle" pressed={k.id === draft.categoryId} onClick={() => update({ categoryId: k.id })} className="justify-start px-2.5 text-left text-14">
            <PlaceMark icon={k.icon} color={k.color} size={24} />
            {k.name}
          </Chip>
        ))}
        {!shared && <button type="button" onClick={() => !blocked() && kindSheet.open('reg')} className="flex min-h-11 items-center gap-2 rounded-ctl border-[1.5px] border-dashed border-field px-2.5 text-14 font-bold">
          <Icon name="plus" size={18} />새 종류
        </button>}
      </div>

      <p className="mt-4 mb-1.5 text-14 font-bold">위치</p>
      <div className={cx('flex min-h-13 items-center gap-2.5 rounded-ctl border-[1.5px] py-1 pr-1 pl-3.5 text-15 leading-snug', draft.lat !== null ? 'border-ink' : 'border-dashed border-field')}>
        <Icon name={draft.lat !== null ? 'check' : 'map'} />
        <span className="min-w-0 flex-1">{draft.lat !== null ? draft.locSay || '위치를 정했어요' : '아직 없어요. 없어도 담을 수 있어요.'}</span>
        <Button locked={locked} className="shrink-0 px-3 text-14" onClick={toMap}>{draft.lat !== null ? '다시 찍기' : '지도에서 찍기'}</Button>
      </div>

      <label className="mt-4 mb-1.5 block text-14 font-bold" htmlFor="reg-memo">메모</label>
      <textarea id="reg-memo" className={inputClass} rows={2} maxLength={2000} value={draft.memo} placeholder="예: 조식 포함, 역에서 5분" onChange={(e) => update({ memo: e.target.value })} />
      {(draft.url || saved || shared) && (
        <>
          <label className="mt-4 mb-1.5 block text-14 font-bold" htmlFor="reg-url">링크</label>
          <input id="reg-url" className={inputClass} inputMode="url" maxLength={2000} value={draft.url} placeholder="주소 붙여넣기" onChange={(e) => update({ url: e.target.value })} />
        </>
      )}
      {clash && (
        <Clash
          name={clash.place.title}
          rows={[...new Map(clash.keys.map((k) => [LABEL[k], k])).entries()].map(([label, k]) => ({
            label,
            value: k === 'category_id' ? (kinds.find((x) => x.id === clash.place.category_id)?.name ?? '') : k === 'lat' || k === 'lng' || k === 'address' ? '다른 곳으로 옮겼어요' : String(clash.place[k] ?? ''),
          }))}
          onMine={() => void submit(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      {editing && (
        <div className="mt-3">
          <TextButton danger icon="trash" locked={locked} onClick={() => void del()}>담은 곳에서 지우기</TextButton>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-14 text-red">{error}</p>}
    </Sheet>
  )
}
