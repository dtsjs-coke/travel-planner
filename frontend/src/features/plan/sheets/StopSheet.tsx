/** `stop`(value 장소 id): 메모와 시각은 저장 단추로, 누르는 것(다녀왔어요, 꼭 갈 곳, 옮기기)은 바로 저장한다. */
import { useState, type CSSProperties } from 'react'
import { setLodging, moveItem, reorderItems, updateItem } from '../../../api/items'
import { getTripBundle } from '../../../api/trips'
import { Button, LinkButton, TextButton } from '../../../components/ui/Button'
import { Chip } from '../../../components/ui/Chip'
import { TextAreaField } from '../../../components/ui/Field'
import { Star, Icon } from '../../../components/ui/Icon'
import { inputClass } from '../../../components/ui/inputClass'
import { cx } from '../../../components/ui/cx'
import { AskSave, Sheet } from '../../../components/ui/Sheet'
import { useBackLayer, useSwapLayer } from '../../../hooks/useBackLayer'
import { useEdits } from '../../../hooks/useEdits'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import { dayColor } from '../../../lib/dayColors'
import { cut, ro } from '../../../lib/korean'
import { lockReason } from '../../../lib/lockReason'
import { directionsUrl, type Travel } from '../../../lib/travelText'
import { useAuth } from '../../../context/AuthContext'
import type { ItineraryItem } from '../../../types/models'
import { Clash } from '../../prep/Clash'
import { GONE } from '../../prep/edits'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { baseMoney, curOf, money } from '../../spend/money'
import { useRegDraft } from '../../find/regDraft'
import { chosenTravel } from '../route'
import { pinLabel, findItem, mapsViewUrl, timeText } from '../stops'
import { useStopToggles } from '../useVisit'
import { DetailSheet, MemoText } from './DetailSheet'

export function StopEditSheet(props: SheetViewProps) {
  return <StopSheet {...props} editing />
}

export function StopSheet({ value, close, editing = false }: SheetViewProps & { editing?: boolean }) {
  const { days } = useTrip()
  const found = findItem(days, Number(value))
  // 지우거나 옮기는 사이에 잠깐 없을 수 있다.
  if (!found) {
    return (
      <Sheet title="장소">
        <p className="text-ink-2">지워졌거나 옮긴 장소예요.</p>
      </Sheet>
    )
  }
  const travel = chosenTravel(found.items[found.index - 1], found.item)
  const props = { item: found.item, dayIndex: found.dayIndex, index: found.index, travel }
  return editing && !found.item.departure_from_id ? <Stop key={found.item.id} {...props} close={close} /> : <StopView {...props} />
}

const formOf = (item: ItineraryItem) => ({ notes: item.notes ?? '', start_time: item.start_time?.slice(0, 5) ?? '' })
type Fields = ReturnType<typeof formOf>
const inputOf = ({ start_time, ...rest }: Partial<Fields>) => ({ ...rest, ...(start_time !== undefined && { start_time: start_time || null }) })

interface StopProps {
  item: ItineraryItem
  dayIndex: number
  index: number
  /** 여기로 오는 길에 고른 이동수단 */
  travel?: Travel
}

function Stop({ item, dayIndex, index, travel, close }: StopProps & { close: () => void }) {
  const { bundle, days, status, result } = useTrip()
  const { save, blocked, locked } = useTripSave()
  const { visit, must } = useStopToggles()
  const { remove, show, say } = useNotify()
  const { online, canEdit } = useAuth()
  const spend = useBackLayer('spend')
  const link = useBackLayer('linkexpense')
  const fix = useBackLayer('stopfix')
  const swap = useSwapLayer()
  const stay = days[dayIndex].items.find((stop) => stop.is_lodging)
  const [pinning, setPinning] = useState(false)
  const toggleStay = async () => {
    setPinning(true)
    const done = await save(() => setLodging(item.id, !item.is_lodging))
    setPinning(false)
    if (done.ok) say(item.is_lodging ? '숙소 고정을 풀었어요.' : '오늘 마지막 일정으로 고정했어요.')
  }
  const [, setFixDraft] = useRegDraft()
  const { form, set, unsaved, busy, clash, submit, settle, reset } = useEdits({
    initial: formOf(item),
    read: async () => {
      const latest = findItem((await getTripBundle(bundle.trip.id)).days, item.id)
      return latest && formOf(latest.item)
    },
    send: (patch) => updateItem(item.id, inputOf(patch)),
    save,
  })
  /** 저장했으면 되돌릴 앞의 값, 아니면 null */
  const store = async (base?: Fields) => {
    if (busy || blocked()) return null
    const before = await submit(base)
    if (before !== GONE) return before
    say('지워진 장소예요.')
    return null
  }
  const saveAndClose = async (base?: Fields) => {
    const before = await store(base)
    if (!before) return
    close()
    if (Object.keys(before).length) show({ text: `${cut(item.title)} 저장했어요`, undo: async () => (await save(() => updateItem(item.id, inputOf(before)))).ok })
  }

  // 이 시트를 떠나는 단추: 적던 것이 있으면 먼저 묻고, 답한 뒤에 하려던 일을 한다.
  const [next, setNext] = useState<(() => void) | null>(null)
  const settleFirst = (go: () => void) => {
    if (blocked()) return
    if (unsaved) setNext(() => go)
    else go()
  }
  const openFix = () =>
    settleFirst(() => {
      // 앞에 적다 만 것은 버린다.
      setFixDraft(undefined)
      fix.open(String(item.id))
    })
  const canVisit = status.phase === 'ongoing' || status.phase === 'past'
  const spent = bundle.expenses.filter((e) => e.itinerary_item_id === item.id)

  const move = async (to: number) => {
    if (blocked()) return
    const from = days[dayIndex]
    const order = [...from.items].sort((a, b) => a.position - b.position).map((i) => i.id)
    close()
    const done = await save(() => moveItem(item.id, days[to].id))
    if (!done.ok) return
    show({
      text: `${cut(item.title)}, ${to + 1}일차${ro(`${to + 1}일차`)} 옮겼어요`,
      undo: async () =>
        (
          await save(async () => {
            await moveItem(item.id, from.id)
            await reorderItems(from.id, order)
          })
        ).ok,
    })
  }

  const sub = [`${dayIndex + 1}일차 ${index + 1}번째`, pinLabel(item), item.place_category, item.address].filter(Boolean).join(', ')
  return (
    <Sheet
      title={item.title}
      sub={<span className="block break-words">{sub}</span>}
      unsaved={unsaved}
      onSubmit={() => void saveAndClose()}
      footer={<Button type="submit" variant="primary" locked={locked} busy={busy}>{busy ? '저장하는 중' : '저장'}</Button>}
    >
      <LinkButton data-autofocus variant="primary" wide icon="nav" href={directionsUrl(item, { travel })}>길찾기</LinkButton>
      <div className={cx('mt-2 grid gap-2', canVisit && 'grid-cols-2 narrow:grid-cols-1')}>
        {canVisit && (
          <Chip kind="toggle" pressed={!!item.visited_at} aria-disabled={locked || undefined} onClick={() => void visit(item, !item.visited_at, false)}>
            {item.visited_at ? (
              <>
                <Icon name="check" size={20} />
                다녀왔어요
              </>
            ) : (
              '아직 안 갔어요'
            )}
          </Chip>
        )}
        <Chip kind="toggle" pressed={item.is_must_visit} aria-disabled={locked || undefined} onClick={() => void must(item, !item.is_must_visit)}>
          <Star on={item.is_must_visit} size={20} label={null} />
          {item.is_must_visit ? '꼭 갈 곳' : '꼭 갈 곳으로'}
        </Chip>
      </div>
      {item.lat === null && (
        <div className="mt-3 flex flex-wrap items-center gap-2.5 rounded-ctl border-[1.5px] border-dashed border-field py-2 pr-2 pl-3.5">
          <p className="min-w-0 flex-1 text-15">위치가 아직 없어요</p>
          <Button icon="map" locked={locked} onClick={openFix}>위치 정하기</Button>
        </div>
      )}
      {(locked || result.readOnly) && !canEdit && <p className="mt-3 text-13 text-ink-2">{lockReason(online, canEdit)}</p>}
      <div className="mt-5">
        <TextAreaField label="메모" rows={2} maxLength={2000} placeholder="기억해 둘 것" readOnly={locked} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <div className="mt-3.5 flex min-h-14 items-center gap-3 border-t border-line">
        <label htmlFor="stop-time" className="min-w-0 flex-1 font-bold whitespace-nowrap">시각</label>
        <input id="stop-time" type="time" className={cx(inputClass, 'w-40! shrink-0')} readOnly={locked} value={form.start_time} onChange={(e) => set({ start_time: e.target.value })} />
      </div>
      {clash && (
        <Clash
          name={item.title}
          rows={clash.keys.map((k) => ({ label: k === 'notes' ? '메모' : '시각', value: clash.theirs[k] }))}
          onMine={() => void saveAndClose(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      {spent.map((e) => (
        <div key={e.id} className="flex min-h-14 items-center gap-3 border-t border-line">
          <span className="min-w-0 flex-1 break-words">{e.title}</span>
          <TextButton onClick={() => spend.open(String(e.id))}>
            {money(e.amount, curOf(bundle.currencies, e.currency))} 고치기
          </TextButton>
        </div>
      ))}
      {!bundle.expenses_hidden && <div className="flex min-h-14 flex-wrap items-center gap-x-3 border-t border-line py-1">
        <b className="w-full pt-1 text-14">
          여기서 쓴 돈
          {spent.length > 1 && spent.every((e) => e.base_amount !== null) && <small className="ml-2 font-normal text-ink-2">{baseMoney(bundle)(spent.reduce((n, e) => n + (e.base_amount ?? 0), 0))}</small>}
        </b>
        <TextButton icon="plus" locked={locked} onClick={() => !blocked() && spend.open(`item:${item.id}`)}>지출 적기</TextButton>
        <TextButton icon="link" locked={locked} onClick={() => !blocked() && link.open(`item:${item.id}`)}>기존 지출 연결</TextButton>
      </div>}
      <div className="border-t border-line py-2">
        <TextButton locked={locked} disabled={pinning || busy} onClick={() => settleFirst(() => void toggleStay())}>
          {item.is_lodging ? '숙소 고정 해제' : stay ? '이곳으로 숙소 변경' : '오늘 숙소로 지정'}
        </TextButton>
        <p className="pb-1 text-14 text-ink-2">
          {stay && !item.is_lodging && `${cut(stay.title)}의 고정이 풀려요. `}
          {item.is_lodging ? '고정을 풀면 다음 날 자동 출발지도 사라져요.' : '오늘 마지막에 고정하고 다음 날 일정이 있으면 아침 출발지로 넣어요.'}
        </p>
      </div>
      {!item.is_lodging && (
        <TextButton locked={locked} onClick={() => settleFirst(() => swap('archive', `${item.day_id}:${item.id}`))}>메모와 함께 보관하기</TextButton>
      )}
      {!item.is_lodging && days.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2">
          <b className="shrink-0">다른 날로</b>
          <div className="-ml-1 flex flex-wrap gap-1">
            {days.map((d, i) => (
              <button
                key={d.id}
                type="button"
                disabled={i === dayIndex || locked}
                aria-label={`${i + 1}일차로 옮기기, ${longDate(d.date)}`}
                aria-current={i === dayIndex || undefined}
                onClick={() => settleFirst(() => void move(i))}
                className="group grid size-11 place-items-center rounded-ctl disabled:not-aria-[current]:opacity-40"
                style={{ '--c': dayColor(i) } as CSSProperties}
              >
                <i className="grid size-8.5 place-items-center rounded-full border-4 border-(--c) text-15 font-bold not-italic group-aria-[current]:bg-(--c) group-aria-[current]:text-white">
                  {i + 1}
                </i>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex min-h-14 items-center border-t border-line">
        <TextButton icon="edit" locked={locked} onClick={openFix}>이름, 위치, 종류 고치기</TextButton>
      </div>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-t border-line">
        <a className="inline-flex min-h-11 items-center text-14 font-bold underline underline-offset-4" href={mapsViewUrl(item)} target="_blank" rel="noopener noreferrer">
          구글 지도에서 사진 보기
        </a>
        {!item.is_lodging && <TextButton
          danger
          icon="trash"
          locked={locked}
          onClick={() => {
            if (blocked()) return
            close()
            void remove('item', item.id, item.title, spent.length ? '여기에 적은 지출은 남겨 뒀어요' : undefined)
          }}
        >
          지우기
        </TextButton>}
      </div>
      {next && (
        <AskSave
          onSave={() => {
            setNext(null)
            void store().then((before) => before && next())
          }}
          onDiscard={() => {
            setNext(null)
            reset()
            next()
          }}
          onStay={() => setNext(null)}
        />
      )}
    </Sheet>
  )
}

/** 두 접속 방식 모두 장소를 누르면 먼저 내용을 본다. */
function StopView({ item, dayIndex, index, travel }: StopProps) {
  const { bundle } = useTrip()
  const spent = bundle.expenses.filter((e) => e.itinerary_item_id === item.id)
  const time = timeText(item)
  const sub = [`${dayIndex + 1}일차 ${index + 1}번째`, pinLabel(item), item.place_category, item.address].filter(Boolean).join(', ')
  const row = 'flex min-h-14 items-center gap-3 border-t border-line'
  return (
    <DetailSheet title={item.title} sub={<span className="block break-words">{sub}</span>} readOnly={!!item.departure_from_id} editor="stopedit" value={String(item.id)}>
      <LinkButton data-autofocus variant="primary" wide icon="nav" href={directionsUrl(item, { travel })}>길찾기</LinkButton>
      {(item.visited_at || item.is_must_visit) && (
        <p className="mt-3 flex flex-wrap gap-x-4 font-bold">
          {item.visited_at && (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="check" size={20} />
              다녀왔어요
            </span>
          )}
          {item.is_must_visit && (
            <span className="inline-flex items-center gap-1.5">
              <Star on size={20} label={null} />
              꼭 갈 곳
            </span>
          )}
        </p>
      )}
      {item.departure_from_id && <p className="mt-3 text-14 text-ink-2">전날 숙소에서 출발해요. 이름과 위치는 전날 숙소에서 수정할 수 있어요.</p>}
      {item.notes && <div className="mt-4"><MemoText text={item.notes} /></div>}
      <div className="mt-4">
        {time && (
          <div className={row}>
            <b className="flex-1">시각</b>
            <span>{time}</span>
          </div>
        )}
        {spent.map((e) => (
          <div key={e.id} className={row}>
            <span className="min-w-0 flex-1 break-words">{e.title}</span>
            <span>{money(e.amount, curOf(bundle.currencies, e.currency))}</span>
          </div>
        ))}
        <div className="flex min-h-14 items-center border-t border-line">
          <a className="inline-flex min-h-11 items-center text-14 font-bold underline underline-offset-4" href={mapsViewUrl(item)} target="_blank" rel="noopener noreferrer">
            구글 지도에서 사진 보기
          </a>
        </div>
      </div>
    </DetailSheet>
  )
}
