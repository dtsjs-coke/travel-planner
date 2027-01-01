import { useState } from 'react'
import { archiveStops, restoreStops } from '../../../api/items'
import { Button, TextButton } from '../../../components/ui/Button'
import { Sheet } from '../../../components/ui/Sheet'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import type { ItineraryItem } from '../../../types/models'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { byPosition, pinLabel, timeText } from '../stops'
import { MemoText } from './DetailSheet'

export function ArchiveSheet({ value, close }: SheetViewProps) {
  const { days } = useTrip()
  const { save, locked } = useTripSave()
  const { say } = useNotify()
  const [dayId, initial] = (value ?? '').split(':').map(Number)
  const day = days.find((d) => d.id === dayId)
  const groups = new Map<string, ItineraryItem[]>()
  for (const d of days) {
    for (const item of byPosition(d.archived_items ?? [])) {
      const group = item.archive_group
      if (!group) continue
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group)!.push(item)
    }
  }
  const [selecting, setSelecting] = useState(!!initial || !groups.size)
  const [checked, setChecked] = useState<number[]>(initial ? [initial] : [])
  const [busy, setBusy] = useState(false)
  if (!day) return <Sheet title="일정 보관함">날짜를 다시 선택해 주세요.</Sheet>
  const choices = byPosition(day.items).filter((item) => !pinLabel(item))
  const ids = choices.filter((i) => checked.includes(i.id)).map((i) => i.id)
  const finish = async (action: () => Promise<void>, text: string) => {
    if (busy) return
    setBusy(true)
    const done = await save(action)
    setBusy(false)
    if (done.ok) {
      close()
      say(text)
    }
  }
  const date = longDate(day.date)
  return (
    <Sheet title="일정 보관함" sub={date} footer={selecting && (
      <Button variant="primary" locked={locked} busy={busy} disabled={!ids.length}
        onClick={() => void finish(() => archiveStops(day.id, ids), `${ids.length}곳을 보관했어요.`)}>
        {ids.length ? `선택한 ${ids.length}곳 보관` : '보관할 장소를 선택하세요'}
      </Button>
    )}>
      <div className="mb-4 grid grid-cols-2 gap-2">
        <Button aria-pressed={!selecting} variant={!selecting ? 'primary' : undefined} onClick={() => setSelecting(false)}>보관한 경로 ({groups.size})</Button>
        <Button aria-pressed={selecting} variant={selecting ? 'primary' : undefined} onClick={() => setSelecting(true)}>장소 보관하기</Button>
      </div>
      {selecting ? <>
        <p className="text-14 text-ink-2">선택한 곳을 일정에서 빼고 메모와 함께 순서대로 보관해요. 이미 적은 지출은 정산에 남아요.</p>
        {choices.length > 0 && <TextButton onClick={() => setChecked(ids.length === choices.length ? [] : choices.map((i) => i.id))}>
          {ids.length === choices.length ? '선택 해제' : '전체 선택'}
        </TextButton>}
        {choices.map((item) => (
          <label key={item.id} className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line py-3">
            <input type="checkbox" className="size-5 shrink-0" checked={ids.includes(item.id)}
              onChange={(e) => setChecked(e.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id))} />
            <span className="min-w-0 break-words">
              <b>{item.title}</b>
              <small className="line-clamp-2 text-14 text-ink-2">{item.notes || item.address}</small>
            </span>
          </label>
        ))}
        {!choices.length && <p className="mt-5">이날 보관할 장소가 없어요.</p>}
        {choices.length < day.items.length && <p className="mt-3 text-14 text-ink-2">고정된 숙소는 고정을 푼 뒤 보관할 수 있어요.</p>}
      </> : <>
        {!groups.size && <p>아직 보관한 경로가 없어요.</p>}
        {[...groups].map(([group, stops]) => {
          const source = days.find((d) => d.id === stops[0].day_id)!
          return (
            <section key={group} className="border-t border-line py-4">
              <h3 className="text-14 font-bold text-ink-2">{longDate(source.date)} · {stops.length}곳</h3>
              <ol className="my-3 list-decimal space-y-3 pl-6">
                {stops.map((stop) => (
                  <li key={stop.id} className="wrap-anywhere">
                    <b>{stop.title}</b> {timeText(stop)}
                    {stop.address && <p className="text-14 text-ink-2">{stop.address}</p>}
                    {stop.notes && <MemoText text={stop.notes} />}
                    {source.archived_memos?.filter((m) => m.after_item_id === stop.id).map((m) => (
                      <div key={m.id} className="mt-1 border-l-2 border-field pl-2 text-14"><MemoText text={m.text} /></div>
                    ))}
                  </li>
                ))}
              </ol>
              <Button locked={locked} disabled={busy} onClick={() => void finish(() => restoreStops(stops[0].id, day.id), `${date} 일정에 넣었어요.`)}>
                {source.id === day.id ? '원래 자리에 복원' : `${date}에 넣기`}
              </Button>
            </section>
          )
        })}
      </>}
    </Sheet>
  )
}
