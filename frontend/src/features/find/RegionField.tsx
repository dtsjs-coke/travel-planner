/** 지역 칸(6.7의 1). 글자마다 부르지 않고 "찾기" 줄이나 엔터를 눌렀을 때만 이름을 검색한다. */
import { useId, type FormEvent } from 'react'
import { toApiError } from '../../api/client'
import { searchPlaces } from '../../api/places'
import { Spinner } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { useNotify } from '../../hooks/useNotify'
import { messageForError } from '../../lib/errorMessages'
import { cut } from '../../lib/korean'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { areaName, REGION_EMPTY, REGION_KEY, type RegionQuery } from './region'
import { useFind } from './useFind'

interface Option {
  key: string
  name: string
  sub: string
  lat: number
  lng: number
}

/** 일정과 담은 곳에 있는 곳. 역, 숙소를 먼저 */
function useHints(): Option[] {
  const { days, bundle } = useTrip()
  const all = [
    ...days.flatMap((d) => d.items.map((i) => ({ name: i.title, sub: i.place_category ?? '', lat: i.lat, lng: i.lng }))),
    ...bundle.saved_places.map((p) => ({ name: p.title, sub: p.place_category ?? '', lat: p.lat, lng: p.lng })),
  ]
  const rank = (s: { name: string; sub: string }) => (/역$/.test(s.name) || /역$/.test(s.sub) ? 0 : /숙소|호텔|료칸/.test(`${s.name} ${s.sub}`) ? 1 : 2)
  const seen = new Set<string>()
  const out: Option[] = []
  all.forEach((s, i) => {
    if (s.lat === null || s.lng === null || seen.has(s.name)) return
    seen.add(s.name)
    out.push({ key: `h${i}`, name: s.name, sub: s.sub, lat: s.lat, lng: s.lng })
  })
  return out.sort((a, b) => rank(a) - rank(b))
}

export function RegionField({ floating }: { floating?: boolean }) {
  const find = useFind()
  const { blocked } = useTripSave()
  const { say } = useNotify()
  const hints = useHints()
  const [q, setQ] = useTripState<RegionQuery>(REGION_KEY, REGION_EMPTY)
  const listId = useId()
  const text = q.text ?? find.label
  const typed = (q.text ?? '').trim()
  const found = q.found && q.found.query === typed ? q.found.places : null

  const choose = (o: { name: string; lat: number; lng: number }) => {
    setQ(REGION_EMPTY)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    find.setArea(o.name, { lat: o.lat, lng: o.lng })
  }

  const run = async (e: FormEvent) => {
    e.preventDefault()
    if (!typed || q.busy || blocked()) return
    setQ((s) => ({ ...s, busy: true }))
    try {
      const places = await searchPlaces(typed)
      if (places.length === 1) choose({ ...places[0], name: areaName(typed, places[0].name) })
      else setQ((s) => ({ ...s, busy: false, open: true, found: { query: typed, places } }))
    } catch (err) {
      setQ((s) => ({ ...s, busy: false }))
      say(messageForError(toApiError(err), '지역을 찾지 못했어요. 다시 해 주세요.'))
    }
  }

  const options: Option[] = found
    ? found.map((p) => ({ key: p.place_id, name: p.name, sub: p.formatted_address, lat: p.lat, lng: p.lng }))
    : hints.filter((h) => h.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 6)

  return (
    <form
      role="search"
      onSubmit={(e) => void run(e)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setQ((s) => (s.open ? { ...s, open: false, text: null } : s))
      }}
      onKeyDown={(e) => e.key === 'Escape' && setQ(REGION_EMPTY)}
      className={cx(
        'overflow-hidden rounded-ctl border-[1.5px] bg-paper focus-within:outline-3 focus-within:-outline-offset-1 focus-within:outline-ink',
        floating ? 'border-ink shadow-float' : 'border-field',
      )}
    >
      <label className="flex items-center gap-2 pl-3">
        {q.busy ? <Spinner /> : <Icon name="search" size={20} />}
        <span className="sr-only">지역 이름으로 찾기</span>
        <input
          type="text"
          data-region
          value={text}
          placeholder="지역이나 역 이름"
          autoComplete="off"
          maxLength={40}
          enterKeyHint="search"
          aria-expanded={q.open}
          aria-controls={listId}
          onFocus={(e) => {
            e.currentTarget.select()
            setQ((s) => ({ ...s, open: true }))
          }}
          onClick={() => setQ((s) => (s.open ? s : { ...s, open: true }))}
          onChange={(e) => setQ((s) => ({ ...s, open: true, text: e.target.value }))}
          className="min-h-11.5 w-full min-w-0 flex-1 bg-transparent pr-2 text-16 font-bold outline-none! placeholder:font-normal placeholder:text-hint"
        />
      </label>
      {q.open && (
        <ul id={listId} className="max-h-60 divide-y divide-line overflow-y-auto border-t border-line tiny:max-h-32">
          {!found && !typed && options.length > 0 && <li className="bg-ground px-3.5 py-1 text-13 text-ink-2">일정에 있는 곳</li>}
          {options.map((o) => (
            <li key={o.key}>
              <button type="button" onClick={() => choose(found ? { ...o, name: areaName(typed, o.name) } : o)} className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-ground focus-visible:-outline-offset-3">
                <b className="min-w-0 flex-1 break-words">{o.name}</b>
                {o.sub && <small className="line-clamp-1 max-w-[45%] text-13 text-ink-2">{o.sub}</small>}
              </button>
            </li>
          ))}
          {found && found.length === 0 && <li className="px-3.5 py-3 text-14 text-ink-2">찾은 곳이 없어요. 다른 이름으로 찾아보세요.</li>}
          {!found && typed && (
            <li>
              <button type="submit" className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left font-bold hover:bg-ground focus-visible:-outline-offset-3">
                <Icon name="search" size={20} />"{cut(typed, 20)}" 찾기
              </button>
            </li>
          )}
          {!typed && !options.length && <li className="px-3.5 py-3 text-14 text-ink-2">지역이나 역 이름을 적어 주세요.</li>}
        </ul>
      )}
    </form>
  )
}
