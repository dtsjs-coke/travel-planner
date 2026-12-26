/** `task` 시트: 내용, 담당, 기한은 저장 단추로, 옮기기와 지우기는 바로 저장한다. 값은 할 일 id. */
import { useRef, useState } from 'react'
import { createChecklistItem, updateChecklistItem } from '../../api/checklist'
import { getTripBundle } from '../../api/trips'
import { Button, TextButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Label } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { AskSave, Sheet } from '../../components/ui/Sheet'
import { useAuth } from '../../context/AuthContext'
import { useEdits } from '../../hooks/useEdits'
import { useNotify } from '../../hooks/useNotify'
import { addDays } from '../../lib/dates'
import { lockReason } from '../../lib/lockReason'
import { localDate } from '../../lib/travelCalc'
import type { ChecklistItem } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'
import { useTaskPatch } from './checklist'
import { Clash } from './Clash'
import { GONE } from './edits'

export function TaskSheet({ value, close }: SheetViewProps) {
  const item = useTripOptional()?.bundle.checklist.find((x) => x.id === Number(value))
  // 내가 지우는 중이면 "지워진 항목" 알림을 띄우지 않는다.
  const [erasing, setErasing] = useState(false)
  // 지우는 동안에도 편집기가 남아 닫기까지 마치게 마지막 값을 들고 있는다.
  const [last, setLast] = useState(item)
  if (item && item !== last) setLast(item)
  const shown = item ?? last
  if (!shown) {
    return (
      <Sheet title="담당과 기한">
        <p className="text-ink-2">지워졌거나 찾을 수 없는 항목이에요.</p>
      </Sheet>
    )
  }
  return <Editor item={shown} gone={!item && !erasing} onErase={setErasing} close={close} />
}

const formOf = ({ text, assignee_id, due_date }: ChecklistItem) => ({ text, assignee_id, due_date })
type Fields = ReturnType<typeof formOf>
const LABEL: Record<keyof Fields, string> = { text: '내용', assignee_id: '담당', due_date: '기한' }

function Editor({ item, gone, onErase, close }: { item: ChecklistItem; gone: boolean; onErase: (on: boolean) => void; close: () => void }) {
  const { bundle } = useTripOptional()!
  const { blocked, save, locked } = useTripSave()
  const { canEdit, online } = useAuth()
  const { show, say, remove } = useNotify()
  const { patch } = useTaskPatch()
  // 담당이나 기한을 고르려고 여는 일이 많아 처음부터 글쇠판을 올리지 않는다.
  const first = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  /** 옮기기 전에 적던 것을 저장할지 묻는 중 */
  const [asking, setAsking] = useState(false)
  const { form, set, unsaved, busy, clash, submit, settle, reset } = useEdits<Fields>({
    initial: formOf(item),
    clean: (f) => ({ ...f, text: f.text.trim() }),
    read: async () => {
      const latest = (await getTripBundle(bundle.trip.id)).checklist.find((x) => x.id === item.id)
      return latest && formOf(latest)
    },
    send: (changed) => updateChecklistItem(item.id, changed),
    save,
  })

  /** 저장했으면 되돌릴 앞의 값, 아니면 null */
  const store = async (base?: Fields) => {
    if (busy || blocked()) return null
    if (!form.text.trim()) {
      setError('내용을 적어 주세요.')
      return null
    }
    const before = await submit(base)
    if (before !== GONE) return before
    say('지워진 항목이에요.')
    return null
  }
  const saveAndClose = async (base?: Fields) => {
    const before = await store(base)
    if (!before) return
    close()
    if (Object.keys(before).length) show({ text: '저장했어요', undo: async () => (await save(() => updateChecklistItem(item.id, before))).ok })
  }

  const revive = async () => {
    const text = form.text.trim()
    if (!text) return setError('내용을 적어 주세요.')
    if (blocked()) return
    const done = await save(() => createChecklistItem(bundle.trip.id, { ...form, text, kind: item.kind }))
    if (!done.ok) return
    close()
    say('새로 올렸어요')
  }

  const move = async () => {
    const was = item.kind
    const next = was === 'todo' ? 'pack' : 'todo'
    if (!(await patch(item.id, { kind: next })).ok) return
    close()
    show({ text: `${next === 'pack' ? '준비물' : '할 일'}로 옮겼어요`, undo: async () => (await patch(item.id, { kind: was })).ok })
  }

  const erase = async () => {
    if (blocked()) return
    onErase(true)
    if (await remove('checklist', item.id, item.text)) close()
    else onErase(false)
  }

  const nameOf = (id: number | null) => (id === null ? '같이' : (bundle.people.find((p) => p.id === id)?.name ?? '모르는 사람'))
  const people = bundle.people.filter((p) => bundle.participants.includes(p.id) || p.id === item.assignee_id)
  const start = bundle.trip.start_date
  const dues = [
    { value: null as string | null, label: '정하지 않음' },
    { value: localDate(), label: '오늘' },
    ...(start && addDays(start, -1) >= localDate() ? [{ value: addDays(start, -1), label: '떠나기 전날' }] : []),
  ]
  const text = (
    <>
      <input
        aria-label="내용"
        maxLength={200}
        autoComplete="off"
        disabled={locked}
        aria-invalid={error ? true : undefined}
        value={form.text}
        onChange={(e) => {
          setError('')
          set({ text: e.target.value })
        }}
        className={inputClass}
      />
      {error && <p role="alert" className="mt-2 text-14 font-bold text-red">{error}</p>}
    </>
  )

  if (gone) {
    return (
      <Sheet title="지워진 항목이에요" unsaved={unsaved} onSubmit={() => void revive()} footer={<Button type="submit" variant="primary" locked={locked}>새로 올리기</Button>}>
        <p className="mb-2">다른 사람이 지웠어요. 아래 내용으로 새로 올릴 수 있어요.</p>
        {text}
      </Sheet>
    )
  }

  return (
    <Sheet
      title="담당과 기한"
      initialFocus={first}
      unsaved={unsaved}
      onSubmit={() => void saveAndClose()}
      footer={<Button type="submit" variant="primary" locked={locked} busy={busy}>{busy ? '저장하는 중' : '저장'}</Button>}
    >
      <div ref={first} tabIndex={-1} className="outline-none!" />
      {locked && <p className="mb-2 text-14">{lockReason(online, canEdit)}</p>}
      <Label className="mt-0">내용</Label>
      {text}
      <Label>누가 챙기나요?</Label>
      <ChipRow label="담당">
        <Chip pressed={form.assignee_id === null} onClick={() => set({ assignee_id: null })}>
          같이
        </Chip>
        {people.map((p) => (
          <Chip key={p.id} pressed={form.assignee_id === p.id} onClick={() => set({ assignee_id: p.id })}>
            {p.name}
          </Chip>
        ))}
      </ChipRow>
      <Label>언제까지 하나요?</Label>
      <ChipRow label="기한">
        {dues.map((d) => (
          <Chip key={d.label} pressed={form.due_date === d.value} onClick={() => set({ due_date: d.value })}>
            {d.label}
          </Chip>
        ))}
        <input type="date" aria-label="기한 날짜 고르기" disabled={locked} value={form.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} className={cx(inputClass, 'w-auto!')} />
      </ChipRow>
      {clash && (
        <Clash
          name={item.text}
          rows={clash.keys.map((k) => ({ label: LABEL[k], value: k === 'assignee_id' ? nameOf(clash.theirs.assignee_id) : (clash.theirs[k] ?? '') }))}
          onMine={() => void saveAndClose(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-2">
        <TextButton locked={locked} onClick={() => !blocked() && (unsaved ? setAsking(true) : void move())}>
          {item.kind === 'todo' ? '준비물로 옮기기' : '할 일로 옮기기'}
        </TextButton>
        <TextButton danger icon="trash" locked={locked} onClick={() => void erase()}>
          지우기
        </TextButton>
      </div>
      {asking && (
        <AskSave
          onSave={() => {
            setAsking(false)
            void store().then((before) => before && move())
          }}
          onDiscard={() => {
            setAsking(false)
            reset()
            void move()
          }}
          onStay={() => setAsking(false)}
        />
      )}
    </Sheet>
  )
}
