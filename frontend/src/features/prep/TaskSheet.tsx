/** `task` 시트: 내용, 담당, 기한, 옮기기, 지우기. 저절로 저장한다. 값은 할 일 id. */
import { useRef, useState } from 'react'
import { createChecklistItem, updateChecklistItem } from '../../api/checklist'
import { Button, TextButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Label } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { SaveState } from '../../components/ui/Status'
import { useAuth } from '../../context/AuthContext'
import { useAutoText, type AutoStatus } from '../../hooks/useAutoText'
import { useNotify } from '../../hooks/useNotify'
import { addDays } from '../../lib/dates'
import { lockReason } from '../../lib/lockReason'
import { localDate } from '../../lib/travelCalc'
import type { ChecklistItem } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'
import { useTaskPatch } from './checklist'
import { GONE, orGone } from './edits'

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

function Editor({ item, gone, onErase, close }: { item: ChecklistItem; gone: boolean; onErase: (on: boolean) => void; close: () => void }) {
  const { bundle } = useTripOptional()!
  const { blocked, save, locked } = useTripSave()
  const { canEdit, online } = useAuth()
  const { show, say, remove } = useNotify()
  const { patch } = useTaskPatch()
  // 담당이나 기한을 고르려고 여는 일이 많아 처음부터 글쇠판을 올리지 않는다.
  const first = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<AutoStatus>('idle')
  const { text, setText, status, flush } = useAutoText(item.text, async (value) =>
    {
      if (!value.trim() || gone) return true
      const done = await save(() => orGone(updateChecklistItem(item.id, { text: value.trim() })))
      if (done.ok && done.value === GONE) say('지워진 항목이에요.')
      return done.ok && done.value !== GONE
    },
  )

  const revive = async () => {
    const trimmed = text.trim()
    if (!trimmed || blocked()) return
    const done = await save(() =>
      createChecklistItem(bundle.trip.id, { text: trimmed, kind: item.kind, assignee_id: item.assignee_id, due_date: item.due_date }),
    )
    if (!done.ok) return
    close()
    say('새로 올렸어요')
  }

  const set = async (input: Parameters<typeof patch>[1]) => {
    setPicked('saving')
    setPicked((await patch(item.id, input)).ok ? 'saved' : 'idle')
  }

  const move = async () => {
    if (blocked()) return
    await flush()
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

  const people = bundle.people.filter((p) => bundle.participants.includes(p.id) || p.id === item.assignee_id)
  const start = bundle.trip.start_date
  const dues = [
    { value: null as string | null, label: '정하지 않음' },
    { value: localDate(), label: '오늘' },
    ...(start && addDays(start, -1) >= localDate() ? [{ value: addDays(start, -1), label: '떠나기 전날' }] : []),
  ]

  if (gone) {
    return (
      <Sheet title="지워진 항목이에요" footer={<Button variant="primary" locked={locked} onClick={() => void revive()}>새로 올리기</Button>}>
        <p className="mb-2">다른 사람이 지웠어요. 아래 내용으로 새로 올릴 수 있어요.</p>
        <input aria-label="내용" maxLength={200} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </Sheet>
    )
  }

  return (
    <Sheet title="담당과 기한" initialFocus={first} sub={<SaveState status={status === 'idle' ? picked : status} onRetry={() => void flush()} />}>
      <div ref={first} tabIndex={-1} className="outline-none!" />
      {locked && <p className="mb-2 text-14">{lockReason(online, canEdit)}</p>}
      <Label className="mt-0">내용</Label>
      <input aria-label="내용" maxLength={200} autoComplete="off" disabled={locked} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      <Label>누가 챙기나요?</Label>
      <ChipRow label="담당">
        <Chip pressed={item.assignee_id === null} onClick={() => void set({ assignee_id: null })}>
          같이
        </Chip>
        {people.map((p) => (
          <Chip key={p.id} pressed={item.assignee_id === p.id} onClick={() => void set({ assignee_id: p.id })}>
            {p.name}
          </Chip>
        ))}
      </ChipRow>
      <Label>언제까지 하나요?</Label>
      <ChipRow label="기한">
        {dues.map((d) => (
          <Chip key={d.label} pressed={item.due_date === d.value} onClick={() => void set({ due_date: d.value })}>
            {d.label}
          </Chip>
        ))}
        <input type="date" aria-label="기한 날짜 고르기" disabled={locked} value={item.due_date ?? ''} onChange={(e) => void set({ due_date: e.target.value || null })} className={cx(inputClass, 'w-auto!')} />
      </ChipRow>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-2">
        <TextButton locked={locked} onClick={() => void move()}>
          {item.kind === 'todo' ? '준비물로 옮기기' : '할 일로 옮기기'}
        </TextButton>
        <TextButton danger icon="trash" locked={locked} onClick={() => void erase()}>
          지우기
        </TextButton>
      </div>
    </Sheet>
  )
}
