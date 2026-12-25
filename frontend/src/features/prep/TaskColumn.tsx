/** 할 일·준비물(명세 6.8). 묶음마다 적는 칸이 늘 있다. */
import { useState, type FormEvent } from 'react'
import { createChecklistBulk, createChecklistItem, deleteChecklistItem, type ChecklistInput } from '../../api/checklist'
import { Button } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { inputClass } from '../../components/ui/inputClass'
import { Gap, Row } from '../../components/ui/Row'
import { PersonTag } from '../../components/ui/Tags'
import { CheckRow } from '../../components/ui/Toggle'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { localDate } from '../../lib/travelCalc'
import type { ChecklistItem, ChecklistKind } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { dueText, useTaskPatch } from './checklist'

const BASIC: ChecklistInput[] = [
  { text: '여권', kind: 'pack' },
  { text: '충전기', kind: 'pack' },
  { text: '돼지코', kind: 'pack' },
  { text: '상비약', kind: 'pack' },
  { text: '보조배터리', kind: 'pack' },
  { text: '환전하기', kind: 'todo' },
  { text: '여행자보험 들기', kind: 'todo' },
  { text: '유심이나 로밍 정하기', kind: 'todo' },
]
const norm = (text: string) => text.replace(/\s/g, '').toLowerCase()

export function TaskColumn() {
  const { bundle } = useTrip()
  const { blocked, save, locked } = useTripSave()
  const { show } = useNotify()
  const [showDone, setShowDone] = useTripState('prep.done', false)
  const [busy, setBusy] = useState(false)

  const viewer = useViewer()
  const list = bundle.checklist
  const done = list.filter((x) => x.is_checked)
  const basics = BASIC.filter((b) => !list.some((x) => norm(x.text) === norm(b.text)))

  const addBasics = async () => {
    if (busy || blocked()) return
    setBusy(true)
    const result = await save(() => createChecklistBulk(bundle.trip.id, basics))
    setBusy(false)
    if (!result.ok) return
    const ids = result.value.created.map((x) => x.id)
    show({
      text: `기본 준비물 ${ids.length}개를 넣었어요`,
      undo: async () => (await save(() => Promise.all(ids.map(deleteChecklistItem)))).ok,
    })
  }

  return (
    <>
      <Group kind="todo" title="할 일" placeholder="할 일 적기" />
      <Gap />
      <Group kind="pack" title="준비물" placeholder="가져갈 것 적기" />
      {!viewer && basics.length > 0 && (
        <Row
          icon="plus"
          title="기본 준비물 넣기"
          sub={`${basics.slice(0, 3).map((b) => b.text).join(', ')}${basics.length > 3 ? ` 등 ${basics.length}개` : ''}`}
          end={null}
          locked={locked}
          disabled={busy}
          className="border-t border-line"
          onClick={() => void addBasics()}
        />
      )}
      {done.length > 0 && (
        <>
          <Gap />
          <Row title={`챙긴 것 ${done.length}개`} aria-expanded={showDone} end={<Icon name={showDone ? 'up' : 'down'} size={20} />} onClick={() => setShowDone(!showDone)} />
          {showDone && (
            <ul>
              {done.map((x) => (
                <TaskRow key={x.id} item={x} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

function Group({ kind, title, placeholder }: { kind: ChecklistKind; title: string; placeholder: string }) {
  const { bundle } = useTrip()
  const { blocked, save, locked } = useTripSave()
  const [text, setText] = useTripState(`prep.new.${kind}`, '')
  const [busy, setBusy] = useState(false)
  const viewer = useViewer()

  const all = bundle.checklist.filter((x) => x.kind === kind)
  const open = all.filter((x) => !x.is_checked)
  // 할 일은 기한이 빠른 순서, 준비물은 넣은 순서
  open.sort((a, b) => (kind === 'todo' ? (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') : 0) || a.id - b.id)

  const add = async (e: FormEvent) => {
    e.preventDefault()
    const value = text.trim()
    if (!value || busy || blocked()) return
    setBusy(true)
    const result = await save(() => createChecklistItem(bundle.trip.id, { text: value, kind }))
    setBusy(false)
    if (result.ok) setText((now) => (now.trim() === value ? '' : now))
  }

  return (
    <section>
      <div className="flex items-baseline gap-2 px-5 pt-4 pb-1">
        <h3 className="text-18 font-bold">{title}</h3>
        <small className="text-13 text-ink-2">{open.length ? `${open.length}개 남음` : all.length ? '다 챙겼어요' : '아직 없어요'}</small>
      </div>
      <ul>
        {open.map((x) => (
          <TaskRow key={x.id} item={x} />
        ))}
      </ul>
      {!viewer && (
      <form className="flex gap-2 border-t border-line px-5 pt-2.5 pb-3.5" onSubmit={add}>
        <input aria-label={`${title} 적기`} placeholder={placeholder} maxLength={200} autoComplete="off" enterKeyHint="done" disabled={locked} value={text} onChange={(e) => setText(e.target.value)} className={cx(inputClass, 'flex-1')} />
        <Button type="submit" locked={locked} busy={busy} className="shrink-0">
          추가
        </Button>
      </form>
      )}
    </section>
  )
}

function TaskRow({ item }: { item: ChecklistItem }) {
  const { bundle, me } = useTrip()
  const { blocked, locked } = useTripSave()
  const sheet = useBackLayer('task')
  const { check } = useTaskPatch()
  const person = bundle.people.find((p) => p.id === item.assignee_id)
  const due = item.due_date && !item.is_checked ? dueText(item.due_date) : null
  if (useViewer()) {
    return (
      <li className="flex min-h-13 items-center gap-3 border-t border-line px-5 py-2">
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center">
          {item.is_checked ? <Icon name="check" size={22} /> : <i className="size-2 rounded-full bg-field" />}
        </span>
        <span className={cx('min-w-0 flex-1 break-words', item.is_checked && 'text-ink-2')}>
          <span className="sr-only">{item.is_checked ? '챙김, ' : '아직, '}</span>
          {item.text}
        </span>
        {due && <span className="text-14 whitespace-nowrap">{due}</span>}
        <PersonTag name={person?.name} />
      </li>
    )
  }
  return (
    <li className="flex items-stretch border-t border-line">
      <CheckRow checked={item.is_checked} locked={locked} className="flex-1" onChange={(v) => void check(item, v)}>
        {item.text}
      </CheckRow>
      <button
        type="button"
        aria-disabled={locked || undefined}
        aria-label={`${item.text} 담당과 기한 정하기. 지금 담당 ${person?.name ?? '같이'}${due ? `, ${due}` : ''}`}
        onClick={() => !blocked() && sheet.open(String(item.id))}
        className="flex min-w-16 shrink-0 items-center justify-end gap-2 pr-5 pl-2 text-14 focus-visible:-outline-offset-3"
      >
        {due && <span className={cx('whitespace-nowrap', item.due_date! < localDate() && 'font-bold')}>{due}</span>}
        <PersonTag name={person?.name} me={person !== undefined && person.id === me.personId} />
      </button>
    </li>
  )
}
