/** `sort`(value 날 id): 옛 "일정 AI 정렬". 서버가 그대로 두는 세 자리를 누르기 전에 보여 준다(ADR-0013). */
import { useState, type CSSProperties } from 'react'
import { reorderItems } from '../../../api/items'
import { sortItinerary, type RouteSortStyle } from '../../../api/itinerarySort'
import { Button, TextButton } from '../../../components/ui/Button'
import { Chip, ChipRow } from '../../../components/ui/Chip'
import { Sheet } from '../../../components/ui/Sheet'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import { dayColor } from '../../../lib/dayColors'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { byPosition } from '../stops'

const STYLES: [RouteSortStyle, string][] = [['nearest', '가까운 곳부터'], ['farthest', '먼 곳부터'], ['balanced', '중간쯤부터']]

export function SortSheet({ value, close }: SheetViewProps) {
  const { tripId, days } = useTrip()
  const { save, locked } = useTripSave()
  const { show, say } = useNotify()
  const [picked, setPicked] = useState<number[]>([Number(value)])
  const [style, setStyle] = useState<RouteSortStyle>('nearest')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const lists = days.map((d) => byPosition(d.items))
  const last = days.length - 1
  const on = (i: number) => picked.includes(days[i]?.id) && lists[i].length > 1
  const keep: [string, string][] = []
  if (days.length && on(0)) keep.push(['여행 시작', lists[0][0].title], ['첫날 끝', lists[0][lists[0].length - 1].title])
  if (last > 0 && on(last)) keep.push(['여행 끝', lists[last][lists[last].length - 1].title])

  const submit = async () => {
    if (!picked.length) return setError('며칠째를 놓을지 골라 주세요.')
    setError('')
    const before = new Map(days.map((d, i) => [d.id, lists[i].map((x) => x.id)]))
    setBusy(true)
    const done = await save(() => sortItinerary(tripId, { day_ids: picked, style }))
    setBusy(false)
    if (!done.ok) return
    const { sorted_days, failed_days } = done.value
    const changed = sorted_days.filter((d) => d.changed)
    if (failed_days.length) setError(failed_days.map((f) => f.message).join(' '))
    if (!changed.length) {
      if (!failed_days.length) say('이미 이 순서예요.')
      return
    }
    if (!failed_days.length) close()
    const none = sorted_days.reduce((n, d) => n + d.unlocatable_item_count, 0)
    const which = changed.length === 1 ? `${days.findIndex((d) => d.id === changed[0].day_id) + 1}일차` : `${changed.length}일치`
    show({
      text: `${which} 순서를 다시 놓았어요${none ? `. 위치 없는 ${none}곳은 뒤에 뒀어요` : ''}`,
      undo: async () =>
        (
          await save(async () => {
            for (const d of changed) await reorderItems(d.day_id, before.get(d.day_id)!)
          })
        ).ok,
    })
  }

  return (
    <Sheet
      title="가까운 순서로 놓기"
      sub="가까운 곳끼리 이어지게 놓아요."
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" busy={busy} locked={locked}>
          이대로 놓기
        </Button>
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-14 font-bold">며칠째를 놓을까요?</p>
        {days.length > 1 && (
          <TextButton onClick={() => setPicked(picked.length === days.length ? [] : days.map((d) => d.id))}>
            {picked.length === days.length ? '모두 빼기' : '모두 고르기'}
          </TextButton>
        )}
      </div>
      <div role="group" aria-label="순서를 놓을 날" className="-ml-1 flex flex-wrap gap-1">
        {days.map((d, i) => (
          <button
            key={d.id}
            type="button"
            aria-pressed={picked.includes(d.id)}
            aria-label={`${i + 1}일차, ${longDate(d.date)}`}
            onClick={() => {
              setError('')
              setPicked(picked.includes(d.id) ? picked.filter((x) => x !== d.id) : [...picked, d.id])
            }}
            className="group grid size-11 place-items-center rounded-ctl"
            style={{ '--c': dayColor(i) } as CSSProperties}
          >
            <i className="grid size-8.5 place-items-center rounded-full border-4 border-(--c) text-15 font-bold not-italic group-aria-pressed:bg-(--c) group-aria-pressed:text-white">
              {i + 1}
            </i>
          </button>
        ))}
      </div>
      <p className="mt-5 mb-2 text-14 font-bold">어디부터 갈까요?</p>
      <ChipRow label="어디부터 갈지">
        {STYLES.map(([v, name]) => (
          <Chip key={v} pressed={style === v} onClick={() => setStyle(v)}>
            {name}
          </Chip>
        ))}
      </ChipRow>
      {keep.length > 0 && (
        <>
          <p className="mt-5 mb-2 text-14 font-bold">이 자리는 그대로 둬요</p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
            {keep.map(([label, name]) => (
              <div key={label} className="contents">
                <dt className="text-14 text-ink-2">{label}</dt>
                <dd className="font-bold break-words">{name}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-13 text-ink-2">다르면 닫고, 화살표로 먼저 옮겨 주세요.</p>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-14 font-bold text-red">
          {error}
        </p>
      )}
    </Sheet>
  )
}
