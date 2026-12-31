import { useState } from 'react'
import { linkExpense, type ExpenseLink } from '../../api/expenses'
import { Button } from '../../components/ui/Button'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { useNotify } from '../../hooks/useNotify'
import { monthDay } from '../../lib/dates'
import type { Expense, TripBundle } from '../../types/models'
import { dayLegs } from '../plan/route'
import { byPosition } from '../plan/stops'
import type { SheetViewProps } from '../shell/sheets'
import { useTrip, useTripSave } from '../shell/tripContext'
import { curOf, money } from './money'

interface Destination {
  key: string
  label: string
  date: string
  target: ExpenseLink['target']
}

function destinations(bundle: TripBundle): Destination[] {
  return bundle.days.flatMap((day) => {
    const date = day.date
    const items = byPosition(day.items).map((i) => ({
      key: `item:${i.id}`, label: i.title, date, target: i.id,
    }))
    const legs = dayLegs(day.items).map(({ from, to }) => ({
      key: `leg:${from.id}-${to.id}`, label: `이동 · ${from.title} → ${to.title}`, date,
      target: { from_item_id: from.id, to_item_id: to.id },
    }))
    return [...items, ...legs]
  })
}

function attached(e: Expense): string | null {
  if (e.leg) return `leg:${e.leg.from_item_id}-${e.leg.to_item_id}`
  return e.itinerary_item_id ? `item:${e.itinerary_item_id}` : null
}

export function LinkExpenseSheet({ value, close }: SheetViewProps) {
  const { bundle: live, result } = useTrip()
  // 비교 중에 원격 갱신이 들어와도 사용자가 확인한 내역으로만 요청한다.
  const [bundle, setBundle] = useState(live)
  const { save, blocked, locked } = useTripSave()
  const { say } = useNotify()
  const fromExpense = value?.startsWith('expense:') ?? false
  const [selected, setSelected] = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [keep, setKeep] = useState<ExpenseLink['keep'] | null>(null)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const options = destinations(bundle)
  const entry = bundle.expenses.find((e) => e.id === Number(fromExpense ? value?.slice(8) : selected))
  const selectedTarget = fromExpense ? selected : value
  const unlink = selectedTarget === 'none'
  const dest = options.find((o) => o.key === selectedTarget)
  const current = entry && attached(entry)
  const previous = current && (options.find((o) => o.key === current)?.label ?? '이전 구간')
  const alreadyHere = !!current && current === selectedTarget
  const atTarget = dest ? bundle.expenses.filter((e) => attached(e) === dest.key) : []
  const existing = atTarget.filter((e) => e.id !== entry?.id)
  const canCompareHere = !!current && bundle.expenses.some((e) => e.id !== entry?.id && attached(e) === current)
  const compare = existing.length === 1 ? existing[0] : existing.find((e) => e.id === Number(duplicate))
  const choice = existing.length ? keep : 'both'
  const remaining = choice === 'existing' ? compare : entry
  const removed = choice === 'existing' ? entry : choice === 'incoming' ? compare : null
  const canSave = !!entry && !!(dest || unlink) && !!choice && (choice === 'both' ? !alreadyHere : !!compare)
  const candidates = bundle.expenses.filter((e) => attached(e) !== selectedTarget || atTarget.length > 1)
    .sort((a, b) => Number(b.spent_on === dest?.date) - Number(a.spent_on === dest?.date))
  const amount = (e: Expense) => money(e.amount, curOf(bundle.currencies, e.currency))
  const label = (e: Expense) => `${monthDay(e.spent_on)} · ${e.title} · ${amount(e)}`
  const summary = (e: Expense) => (
    <div className="mt-2 rounded-ctl bg-ground p-3 text-14 wrap-anywhere">
      <b>{label(e)}</b>
      <div className="mt-1 text-ink-2">
        {bundle.people.find((p) => p.id === e.payer_id)?.name ?? '결제자 미정'}
        {' · '}{bundle.choices.find((c) => c.id === e.payment_method_id)?.name ?? '결제수단 미정'}
        {' · '}{e.shares.length}명 분담
      </div>
      {e.memo && <p className="mt-1 whitespace-pre-wrap">{e.memo}</p>}
    </div>
  )

  const submit = async () => {
    if (!canSave || busy || blocked() || !entry || !choice || stale) return
    setBusy(true)
    const done = await save(() => linkExpense(entry.id, {
      target: dest?.target ?? null,
      seen: Object.fromEntries([entry, ...existing].map((e) => [e.id, e.updated_at])),
      keep: choice,
      duplicate_id: choice === 'both' ? undefined : compare?.id,
    }))
    setBusy(false)
    if (!done.ok) {
      result.refetch()
      setStale(true)
      return
    }
    close()
    say(unlink ? '지출은 남기고 연결만 해제했어요.' : removed ? '중복 한 건을 정리하고 연결했어요.' : '기존 지출을 연결했어요.')
  }

  const reset = (next: string) => {
    setSelected(next)
    setDuplicate('')
    setKeep(null)
  }
  const radio = (id: ExpenseLink['keep'], text: string) => (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 text-15">
      <input type="radio" name="keep" checked={keep === id} onChange={() => setKeep(id)} className="size-5 shrink-0 accent-ink" />
      {text}
    </label>
  )
  return (
    <Sheet
      title={fromExpense ? '일정 연결' : '기존 지출 연결'}
      sub={fromExpense ? entry?.title : dest?.label}
      onSubmit={() => void submit()}
      footer={stale ? (
        <Button onClick={() => { setBundle(live); reset(''); setStale(false) }}>목록 다시 확인</Button>
      ) : (
        <Button type="submit" variant="primary" disabled={!canSave} locked={locked} busy={busy}>
          {unlink ? '연결만 해제' : removed ? '중복 1건 정리하고 연결' : '연결하기'}
        </Button>
      )}
    >
      <p className="mb-4 text-14 text-ink-2">기존 내역을 그대로 연결해요. 새 지출은 생기지 않아요.</p>
      <label className="block font-bold">
        {fromExpense ? '연결할 일정 또는 이동 구간' : '연결할 지출'}
        <select className={`${inputClass} mt-2 w-full min-w-0 truncate font-normal`} value={selected}
          onChange={(event) => reset(event.target.value)} disabled={busy}>
          <option value="">선택해 주세요</option>
          {fromExpense && current && <option value="none">현재 연결 해제</option>}
          {fromExpense
            ? options.filter((o) => o.key !== current || canCompareHere).map((o) => (
              <option key={o.key} value={o.key}>{monthDay(o.date)} · {o.label}{o.key === current && ' (중복 정리)'}</option>
            ))
            : candidates.map((e) => (
              <option key={e.id} value={e.id}>
                {label(e)}{attached(e) === selectedTarget ? ' (이 일정에서 중복 정리)' : attached(e) ? ' (다른 일정에 연결됨)' : ''}
              </option>
            ))}
        </select>
      </label>
      {(!fromExpense && !candidates.length) && <p className="mt-3">연결할 다른 지출이 없어요.</p>}
      {fromExpense && !options.length && <p className="mt-3">먼저 일정에 장소를 추가해 주세요.</p>}
      {entry && summary(entry)}
      {previous && <p className="mt-2 text-14 wrap-anywhere">현재 연결 · {previous}{selected && !alreadyHere && ' (저장하면 이전 연결 해제)'}</p>}
      {entry && dest && existing.length > 0 && (
        <fieldset className="mt-5 min-w-0">
          <legend className="font-bold">{alreadyHere ? '이미 연결된 중복 지출 중 남길 내역을 골라 주세요.' : '일정에 이미 등록한 지출과 같은 결제인가요?'}</legend>
          {existing.length > 1 && (
            <select aria-label="비교할 지출" className={`${inputClass} mt-2 w-full truncate`} value={duplicate}
              onChange={(event) => { setDuplicate(event.target.value); setKeep(null) }}>
              <option value="">같은 결제라면 비교할 지출 선택</option>
              {existing.map((e) => <option key={e.id} value={e.id}>{label(e)}</option>)}
            </select>
          )}
          {compare && summary(compare)}
          <div className="mt-2 divide-y divide-line">
            {compare && radio('existing', `${alreadyHere ? '비교한 내역' : '일정에 있던 내역'}만 유지 · ${amount(compare)}`)}
            {compare && radio('incoming', `선택한 지출만 유지 · ${amount(entry)}`)}
            {!alreadyHere && radio('both', '서로 다른 결제예요. 모두 유지')}
          </div>
          {removed && remaining && (
            <p role="status" className="mt-2 rounded-ctl bg-ground p-3 text-14 wrap-anywhere">
              ‘{remaining.title}’의 금액과 분담 정보를 유지해요. <strong className="text-red">‘{label(removed)}’ 한 건은 삭제되고 정산에서 빠져요.</strong>
            </p>
          )}
        </fieldset>
      )}
      {stale && <p role="alert" className="mt-3 text-red">저장 결과를 확인해 주세요. 최신 목록에서 다시 선택할 수 있어요.</p>}
    </Sheet>
  )
}
