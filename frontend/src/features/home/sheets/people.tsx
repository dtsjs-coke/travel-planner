/** `people`(value 여행 id), `person`·`persongone`·`same`(value는 JSON) */
import { useState, type FormEvent } from 'react'
import { createPerson, deletePerson, setParticipants, updatePerson } from '../../../api/people'
import { Button, IconButton, TextButton } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/Field'
import { inputClass } from '../../../components/ui/inputClass'
import { Sheet } from '../../../components/ui/Sheet'
import { Loading } from '../../../components/ui/Status'
import { CheckBox } from '../../../components/ui/Toggle'
import { useBackLayer } from '../../../hooks/useBackLayer'
import { useNotify } from '../../../hooks/useNotify'
import { useSave } from '../../../hooks/useSave'
import { useWhoAmI } from '../../../hooks/useWhoAmI'
import { cut, josa } from '../../../lib/korean'
import type { SheetViewProps } from '../../shell/sheets'
import { useCloseSheets } from '../../shell/useCloseSheets'
import { parseValue, useRefreshPeople, useSheetTrip } from './common'

const norm = (name: string) => name.normalize('NFKC').trim().toLowerCase()

export function PeopleSheet({ value }: SheetViewProps) {
  const tripId = Number(value)
  const result = useSheetTrip(tripId)
  const { save, blocked, locked } = useSave({ readOnly: result.readOnly })
  const { say } = useNotify()
  const me = useWhoAmI(result.data?.people)
  const refresh = useRefreshPeople()
  const person = useBackLayer('person')
  const same = useBackLayer('same')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const bundle = result.data

  if (!bundle) {
    return (
      <Sheet title="함께 가는 사람">
        <Loading />
      </Sheet>
    )
  }
  const inTrip = new Set(bundle.participants)
  const list = bundle.people.filter((p) => !p.is_archived || inTrip.has(p.id))
  const join = (ids: number[]) => save(() => setParticipants(tripId, ids))

  const toggle = (id: number) => {
    if (blocked()) return
    if (inTrip.has(id) && inTrip.size === 1) return say('한 명은 남아 있어야 해요.')
    void join(inTrip.has(id) ? bundle.participants.filter((x) => x !== id) : [...bundle.participants, id])
  }

  const add = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('이름을 적어 주세요.')
    const found = bundle.people.filter((p) => norm(p.name) === norm(trimmed))
    const now = found.find((p) => !p.is_archived)
    const old = found.find((p) => p.is_archived)
    if (now && inTrip.has(now.id)) return setError('이미 있는 이름이에요.')
    setError('')
    if (!now && old) return same.open(JSON.stringify({ tripId, personId: old.id, name: old.name }))
    setBusy(true)
    const done = now ? await join([...bundle.participants, now.id]) : await save(() => createPerson({ name: trimmed, trip_id: tripId }))
    setBusy(false)
    if (done.ok) {
      setName('')
      await refresh()
      say(`${trimmed}${josa(trimmed, '을', '를')} 넣었어요.`)
    }
  }

  return (
    <Sheet title="함께 가는 사람" sub="체크한 사람끼리 지출을 나눠요.">
      <ul className="-mx-5 divide-y divide-line">
        {list.map((p, i) => {
          const on = inTrip.has(p.id)
          return (
            <li key={p.id} className="flex items-center pr-2">
              <button
                type="button"
                role="checkbox"
                data-autofocus={i === 0 || undefined}
                aria-checked={on}
                aria-disabled={locked || undefined}
                onClick={() => toggle(p.id)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-5 text-left focus-visible:-outline-offset-3"
              >
                <CheckBox checked={on} />
                <span className="min-w-0">
                  <b className="block break-words">
                    {p.name}
                    {p.id === me.personId ? ' (나)' : ''}
                  </b>
                  {!on && <small className="block text-13 text-ink-2">이 여행에는 안 가요</small>}
                </span>
              </button>
              <IconButton
                icon="edit"
                label={`${p.name} 이름 고치기`}
                locked={locked}
                onClick={() => !blocked() && person.open(JSON.stringify({ tripId, personId: p.id }))}
              />
            </li>
          )
        })}
      </ul>
      <form className="mt-3" noValidate onSubmit={(e) => void add(e)}>
        <label htmlFor="new-person" className="mb-2 block text-14 font-bold">새로 추가하기</label>
        <div className="flex gap-2">
          <input id="new-person" className={inputClass} maxLength={10} placeholder="이름" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" variant="primary" className="shrink-0" busy={busy} locked={locked}>
            추가
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-14 font-bold text-red">
            {error}
          </p>
        )}
      </form>
      <p className="mt-3 text-13 text-ink-2">새로 추가해도 이미 적은 지출은 바뀌지 않아요. 체크를 빼도 그 사람이 낸 기록은 남아요.</p>
    </Sheet>
  )
}

interface PersonValue {
  tripId: number
  personId: number
}

export function PersonSheet({ value }: SheetViewProps) {
  const data = parseValue<PersonValue>(value)
  const result = useSheetTrip(data?.tripId ?? 0)
  const person = result.data?.people.find((p) => p.id === data?.personId)
  if (!person) return null
  return <PersonForm key={person.id} value={value!} person={person} readOnly={result.readOnly} />
}

function PersonForm({ value, person, readOnly }: { value: string; person: { id: number; name: string; is_member: boolean }; readOnly: boolean }) {
  const { save, locked, blocked } = useSave({ readOnly })
  const refresh = useRefreshPeople()
  const gone = useBackLayer('persongone')
  const closeSheets = useCloseSheets()
  const { say } = useNotify()
  const [name, setName] = useState(person.name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) return setError('이름을 적어 주세요.')
    setBusy(true)
    const done = await save(() => updatePerson(person.id, { name: trimmed }))
    setBusy(false)
    if (done.ok) {
      await refresh()
      closeSheets(1)
      say('고쳤어요')
    }
  }

  return (
    <Sheet
      title="이름 고치기"
      unsaved={name !== person.name}
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" busy={busy} locked={locked}>
          저장
        </Button>
      }
    >
      <TextField label="이름" maxLength={10} value={name} error={error} onChange={(e) => setName(e.target.value)} />
      {person.is_member ? (
        <p className="mt-4 text-13 text-ink-2">원래 있던 두 사람은 목록에서 지울 수 없어요. 이 여행에 안 가면 앞 화면에서 체크만 빼 주세요.</p>
      ) : (
        <div className="mt-5">
          <TextButton danger icon="trash" locked={locked} onClick={() => !blocked() && gone.open(value)}>
            목록에서 지우기
          </TextButton>
        </div>
      )}
    </Sheet>
  )
}

export function PersonGoneSheet({ value, close }: SheetViewProps) {
  const data = parseValue<PersonValue>(value)
  const result = useSheetTrip(data?.tripId ?? 0)
  const { save, locked } = useSave({ readOnly: result.readOnly })
  const refresh = useRefreshPeople()
  const closeSheets = useCloseSheets()
  const { say } = useNotify()
  const [busy, setBusy] = useState(false)
  const person = result.data?.people.find((p) => p.id === data?.personId)
  if (!person) return null
  const spent = result.data?.expenses.filter((e) => e.payer_id === person.id || e.shares.some((s) => s.person_id === person.id)).length ?? 0

  const run = async () => {
    setBusy(true)
    const done = await save(() => deletePerson(person.id))
    setBusy(false)
    if (done.ok) {
      await refresh()
      closeSheets(2)
      say(`${cut(person.name)}${josa(person.name, '을', '를')} 목록에서 지웠어요`)
    }
  }

  return (
    <Sheet ask title={`${cut(person.name, 8)}${josa(person.name, '을', '를')} 목록에서 지울까요?`}>
      <p>{spent ? `적어 둔 지출 ${spent}건에는 이름이 그대로 남아요.` : '전에 남긴 기록이 있으면 이름은 그대로 남아요.'}</p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button data-autofocus onClick={close}>그대로 두기</Button>
        <Button variant="danger" icon="trash" busy={busy} locked={locked} onClick={() => void run()}>
          지우기
        </Button>
      </div>
    </Sheet>
  )
}

export function SameSheet({ value }: SheetViewProps) {
  const data = parseValue<PersonValue & { name: string }>(value)
  const result = useSheetTrip(data?.tripId ?? 0)
  const { save, locked } = useSave({ readOnly: result.readOnly })
  const refresh = useRefreshPeople()
  const closeSheets = useCloseSheets()
  const { say } = useNotify()
  const [busy, setBusy] = useState(false)
  if (!data) return null

  const run = async (samePerson: boolean) => {
    setBusy(true)
    const done = await save(async () => {
      if (!samePerson) return void (await createPerson({ name: data.name, trip_id: data.tripId }))
      await updatePerson(data.personId, { is_archived: false })
      const ids = result.data?.participants ?? []
      await setParticipants(data.tripId, [...new Set([...ids, data.personId])])
    })
    setBusy(false)
    if (done.ok) {
      await refresh()
      closeSheets(1)
      say(`${data.name}${josa(data.name, '을', '를')} 넣었어요.`)
    }
  }

  return (
    <Sheet ask title={`예전에 함께 간 ${cut(data.name, 8)}인가요?`}>
      <p>전에 적은 기록에 같은 이름이 있어요. 같은 사람이면 그 기록이 이어져요.</p>
      <div className="mt-5 flex flex-col gap-2">
        <Button variant="primary" data-autofocus busy={busy} locked={locked} onClick={() => void run(true)}>
          네, 같은 사람이에요
        </Button>
        <Button locked={locked} disabled={busy} onClick={() => void run(false)}>
          아니요, 다른 사람이에요
        </Button>
      </div>
    </Sheet>
  )
}
