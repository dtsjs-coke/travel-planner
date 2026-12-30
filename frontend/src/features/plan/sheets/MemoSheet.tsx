/**
 * `memo`는 보기, `memoedit`는 추가와 수정(ADR-0020). 저장 단추로만 저장한다.
 * value: 고칠 때 메모 id, 새로 적을 때 `after:<앞 장소 id>` 또는 `day:<날 id>`(그날의 맨 뒤).
 */
import { useRef, useState } from 'react'
import { createMemo, deleteMemo, updateMemo, type RouteMemoInput } from '../../../api/route'
import { getTripBundle } from '../../../api/trips'
import { Button, TextButton } from '../../../components/ui/Button'
import { Label, TextAreaField, TextField } from '../../../components/ui/Field'
import { inputClass } from '../../../components/ui/inputClass'
import { Sheet } from '../../../components/ui/Sheet'
import { useEdits } from '../../../hooks/useEdits'
import { useNotify } from '../../../hooks/useNotify'
import { longDate } from '../../../lib/dates'
import { cut } from '../../../lib/korean'
import type { TripBundle } from '../../../types/models'
import { Clash } from '../../prep/Clash'
import { GONE } from '../../prep/edits'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { memoAfter } from '../route'
import { byPosition, findItem } from '../stops'
import { DetailSheet, MemoText } from './DetailSheet'

type Day = TripBundle['days'][number]
interface Fields {
  text: string
  time: string
  after_item_id: number | null
}

function findMemo(days: TripBundle['days'], id: number) {
  for (const day of days) {
    const memo = day.memos?.find((m) => m.id === id)
    if (memo) return { day, id, fields: { text: memo.text, time: memo.time?.slice(0, 5) ?? '', after_item_id: memoAfter(byPosition(day.items), memo) } }
  }
  return null
}

function target(days: TripBundle['days'], value = ''): { day: Day; id: number | null; fields: Fields } | null {
  const [kind, id] = value.split(':')
  if (id === undefined) return findMemo(days, Number(kind))
  const blank = { text: '', time: '' }
  if (kind === 'after') {
    const found = findItem(days, Number(id))
    return found && { day: found.day, id: null, fields: { ...blank, after_item_id: found.item.id } }
  }
  const day = days.find((d) => d.id === Number(id))
  return day ? { day, id: null, fields: { ...blank, after_item_id: byPosition(day.items).at(-1)?.id ?? null } } : null
}

export function MemoSheet({ value }: SheetViewProps) {
  const { days } = useTrip()
  const memo = findMemo(days, Number(value))
  if (!memo) return <MissingMemo />
  const { day, id, fields } = memo
  const when = [`${days.indexOf(day) + 1}일차`, longDate(day.date), fields.time].filter(Boolean).join(' · ')
  return (
    <DetailSheet title="메모" sub={when} editor="memoedit" value={String(id)}>
      <div className="mt-2"><MemoText text={fields.text} /></div>
    </DetailSheet>
  )
}

function MissingMemo() {
  return (
    <Sheet title="메모">
      <p className="text-ink-2">지워졌거나 찾을 수 없는 메모예요.</p>
    </Sheet>
  )
}

export function MemoEditSheet({ value, close }: SheetViewProps) {
  const { days } = useTrip()
  const now = target(days, value)
  // 지우거나 저장하는 사이에도 편집기가 남아 닫기까지 마치게 마지막 것을 들고 있는다.
  const [last, setLast] = useState(now)
  if (now && now.day !== last?.day) setLast(now)
  const shown = now ?? last
  if (!shown) return <MissingMemo />
  return <Editor {...shown} close={close} />
}

const inputOf = ({ time, ...rest }: Partial<Fields>): Partial<RouteMemoInput> => ({ ...rest, ...(time !== undefined && { time: time || null }) })
const LABEL: Record<keyof Fields, string> = { text: '메모', time: '시각', after_item_id: '넣을 자리' }

function Editor({ day, id, fields, close }: { day: Day; id: number | null; fields: Fields; close: () => void }) {
  const { bundle, days } = useTrip()
  const { save, blocked, locked } = useTripSave()
  const { say, show, remove } = useNotify()
  const area = useRef<HTMLTextAreaElement>(null)
  /** 새로 넣은 메모의 id */
  const made = useRef<number | null>(null)
  const [error, setError] = useState('')
  const items = byPosition(day.items)
  const { form, set, unsaved, busy, clash, submit, settle } = useEdits<Fields>({
    initial: fields,
    clean: (f) => ({ ...f, text: f.text.trim() }),
    // 새 메모는 견줄 것이 없다.
    read: async () => (id === null ? fields : findMemo((await getTripBundle(bundle.trip.id)).days, id)?.fields),
    send: async (patch) => {
      if (id !== null) return updateMemo(id, inputOf(patch))
      made.current = (await createMemo(day.id, { text: form.text.trim(), ...inputOf({ time: form.time, after_item_id: form.after_item_id }) } as RouteMemoInput)).id
    },
    save,
  })

  const saveAndClose = async (base?: Fields) => {
    if (busy || blocked()) return
    if (!form.text.trim()) {
      setError('메모를 적어 주세요.')
      area.current?.focus()
      return
    }
    const before = await submit(base)
    if (before === GONE) return say(id === null ? '장소가 지워졌거나 옮겨졌어요. 넣을 자리를 다시 골라 주세요.' : '지워진 메모예요.')
    if (!before) return
    close()
    const newId = made.current
    if (newId !== null) show({ text: '메모를 넣었어요', undo: async () => (await save(() => deleteMemo(newId))).ok })
    else if (id !== null && Object.keys(before).length) show({ text: '메모를 저장했어요', undo: async () => (await save(() => updateMemo(id, inputOf(before)))).ok })
    setTimeout(() => document.getElementById(`memo-${newId ?? id}`)?.scrollIntoView({ block: 'nearest' }), 100)
  }

  const place = (itemId: number | null) => {
    const item = items.find((i) => i.id === itemId)
    return item ? `${items.indexOf(item) + 1}. ${cut(item.title, 18)} 다음` : itemId === null ? '하루의 맨 앞' : '지워진 장소 다음'
  }
  return (
    <Sheet
      title={id === null ? '메모 넣기' : '메모 수정'}
      sub={`${days.findIndex((d) => d.id === day.id) + 1}일차 ${longDate(day.date)}`}
      unsaved={unsaved}
      onSubmit={() => void saveAndClose()}
      footer={<Button type="submit" variant="primary" locked={locked} busy={busy}>{busy ? '저장하는 중' : '저장'}</Button>}
    >
      <TextAreaField
        ref={area}
        label="메모"
        rows={2}
        maxLength={500}
        placeholder="예: 여기서 짐 맡기기, 편의점 들르기"
        readOnly={locked}
        error={error}
        value={form.text}
        onChange={(e) => {
          setError('')
          set({ text: e.target.value })
        }}
      />
      <Label htmlFor="memo-place">넣을 자리</Label>
      <select
        id="memo-place"
        className={inputClass}
        disabled={locked}
        value={form.after_item_id ?? ''}
        onChange={(e) => set({ after_item_id: e.target.value ? Number(e.target.value) : null })}
      >
        {[null, ...items.map((i) => i.id)].map((itemId) => (
          <option key={itemId ?? ''} value={itemId ?? ''}>{place(itemId)}</option>
        ))}
        {form.after_item_id !== null && !items.some((i) => i.id === form.after_item_id) && <option value={form.after_item_id}>{place(form.after_item_id)}</option>}
      </select>
      <TextField label="시각" type="time" className="w-40!" hint="안 정해도 돼요" readOnly={locked} value={form.time} onChange={(e) => set({ time: e.target.value })} />
      {clash && (
        <Clash
          name="메모"
          rows={clash.keys.map((k) => ({ label: LABEL[k], value: k === 'after_item_id' ? place(clash.theirs.after_item_id) : clash.theirs[k] }))}
          onMine={() => void saveAndClose(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      {id !== null && (
        <div className="mt-5 flex min-h-14 items-center justify-end border-t border-line">
          <TextButton
            danger
            icon="trash"
            locked={locked}
            onClick={() => {
              if (blocked()) return
              close()
              void remove('memo', id, cut(fields.text, 10))
            }}
          >
            지우기
          </TextButton>
        </div>
      )}
    </Sheet>
  )
}
