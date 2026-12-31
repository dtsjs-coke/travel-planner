/** `spend` 시트: 지출 적기와 고치기(명세 12.1). 값은 지출 id, `item:<장소 id>`, 또는 없음. */
import { useEffect, useRef, useState } from 'react'
import { createChoice } from '../../api/choices'
import { createCurrency } from '../../api/currencies'
import { createExpense, deleteExpense, updateExpense, type ExpenseInput, type ExpensePatch } from '../../api/expenses'
import { createPerson, setParticipants, updatePerson } from '../../api/people'
import { Button, TextButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer, useSwapLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { addDays } from '../../lib/dates'
import { cut, josa, ro } from '../../lib/korean'
import { iconName } from '../../lib/marks'
import { findNextPlace, localDate, parseAmount, previewBaseAmount } from '../../lib/travelCalc'
import { CURRENCIES, crossRate, fetchRates } from '../../lib/tools/exchangeRates'
import type { Choice, Expense } from '../../types/models'
import { findLeg } from '../plan/route'
import { GONE, orGone } from '../prep/edits'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'
import {
  allItems, currencyKey, dateLabel, editDraft, guessCategory, itemCategory, methodKey, newDraft, tidyAmount,
  type Draft,
} from './draft'
import { AddChip, AddRow, Chips, Picker, Say } from './pickers'
import { SHORT_NAMES, baseMoney, curOf, money, num, write } from './money'

type Field = 'cur' | 'rate' | 'payer' | 'method' | 'split' | 'cat' | 'date' | 'item' | 'memo'

export function SpendSheet({ value, close }: SheetViewProps) {
  // 첫 화면처럼 여행 밖에서 열리면 적을 곳이 없다.
  if (!useTripOptional()) {
    return (
      <Sheet title="지출 적기">
        <p className="text-ink-2">여행을 연 다음 지출 탭에서 적어 주세요.</p>
      </Sheet>
    )
  }
  return <Entry value={value} close={close} />
}

function Entry({ value, close }: SheetViewProps) {
  const { bundle } = useTripOptional()!
  const id = value && /^\d+$/.test(value) ? Number(value) : null
  // 처음 한 번만 찾는다. 지운 뒤 묶음이 바뀌어도 시트가 갈아 끼워지지 않게 한다.
  const [original] = useState(() => (id === null ? null : (bundle.expenses.find((e) => e.id === id) ?? null)))
  const [route] = useState(() => value?.startsWith('leg:') ? findLeg(bundle.days, value.slice(4)) : null)
  if (value?.startsWith('leg:') && !route) {
    return (
      <Sheet title="이동 비용 추가">
        <p className="text-ink-2">장소가 지워졌거나 순서가 바뀌었어요. 경로를 다시 골라 주세요.</p>
      </Sheet>
    )
  }
  if (id !== null && !original) {
    return (
      <Sheet title="지출 고치기">
        <p className="text-ink-2">지워졌거나 찾을 수 없는 지출이에요.</p>
      </Sheet>
    )
  }
  const itemId = Number(/^item[:-](\d+)$/.exec(value ?? '')?.[1]) || null
  return <Form original={original} itemId={itemId} route={route} close={close} />
}

interface FormProps {
  original: Expense | null
  itemId: number | null
  route: ReturnType<typeof findLeg>
  close: () => void
}

function Form({ original: opened, itemId, route, close }: FormProps) {
  /** 고치는 동안 남이 지웠다. 적은 내용은 새 지출로 올릴 수 있다. */
  const [gone, setGone] = useState(false)
  const original = gone ? null : opened
  const { bundle, me, todayIndex, status } = useTripOptional()!
  const { blocked, save, locked } = useTripSave()
  const { say, show, remove } = useNotify()
  const choicesSheet = useBackLayer('choices')
  const swap = useSwapLayer()

  const leg = route ? { from_item_id: route.from.id, to_item_id: route.to.id } : opened?.leg
  const [start] = useState<Draft>(() => (original ? editDraft(original) : newDraft(bundle, me.personId, itemId, route)))
  const [draft, setDraft] = useState(start)
  const set = (patch: Partial<Draft>) => {
    setError(null)
    setDraft((d) => ({ ...d, ...patch }))
  }
  const [open, setOpen] = useState<Field | null>(() =>
    !original ? null : original.payer_id === null ? 'payer' : original.fx_source === 'none' ? 'rate' : null,
  )
  const [adding, setAdding] = useState<'payer' | 'split' | 'method' | 'cat' | 'cur' | null>(null)
  const [text, setText] = useState('')
  const [revive, setRevive] = useState<{ id: number; name: string; to: 'payer' | 'split' } | null>(null)
  const [error, setError] = useState<{ field: 'amount' | 'base' | 'rate' | 'title'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [addBusy, setAddBusy] = useState(false)
  const clientId = useRef<string | null>(null)
  const sending = useRef(false)
  const mounted = useRef(true)
  const amountRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const curRef = useRef<HTMLButtonElement>(null)
  const baseRef = useRef<HTMLInputElement>(null)
  const rateRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // 오늘 환율. 못 받으면 같은 여행에서 마지막에 쓴 값을 쓴다.
  const [rates, setRates] = useState<{ rates: Record<string, number>; offline: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    fetchRates().then(
      (r) => alive && setRates(r),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [])

  // --- 지금 값 -------------------------------------------------------------
  const baseCode = bundle.expense_summary.base_currency
  const cur = curOf(bundle.currencies, draft.currency)
  const base = curOf(bundle.currencies, baseCode)
  const won = baseMoney(bundle)
  const foreign = draft.currency !== baseCode
  const stored = original !== null && original.currency === draft.currency

  const today = rates ? crossRate(rates.rates, draft.currency, baseCode) : null
  const lastUsed =
    [...bundle.expenses]
      .filter((e) => e.currency === draft.currency && e.base_currency === baseCode && e.fx_rate !== null)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.fx_rate ?? null
  const fallback = stored ? original.fx_rate : today !== null ? Number(today.toPrecision(10)) : lastUsed
  const usingLast = !stored && draft.rateText === null && fallback !== null && (today === null || rates!.offline)

  const typedRate = draft.rateText === null ? null : Number(draft.rateText.replace(/[,\s]/g, ''))
  const rate =
    draft.rateText === null ? fallback : typedRate && Number.isFinite(typedRate) ? Number((typedRate / cur.per).toPrecision(12)) : null
  const rateValue = draft.rateText ?? (fallback === null ? '' : String(Number((fallback * cur.per).toFixed(4))))

  const parsed = parseAmount(draft.amount, cur.decimals)
  const amount = parsed.ok ? parsed.value : 0
  const charged = parseAmount(draft.base, base.decimals)
  const chargedValue = foreign && charged.ok && charged.value > 0 ? charged.value : null
  const converted = chargedValue ?? previewBaseAmount(amount, rate, base.decimals)

  const rateLine = !foreign
    ? ''
    : chargedValue !== null
      ? `실제로 ${won(chargedValue)}`
      : rate === null || converted === null
        ? '환율을 아직 몰라요. 나중에 채워도 돼요'
        : `${amount ? `약 ${won(converted)}` : `${num(cur.per)}${cur.name} = ${num(rate * cur.per, 1)}${base.name}`}${usingLast ? ' (지난번 환율)' : ''}`

  const people = new Map(bundle.people.map((p) => [p.id, p]))
  const nameOf = (id: number) => cut(people.get(id)?.name ?? '모르는 사람', 8)
  const who = [...new Set([...bundle.participants, ...start.split, ...draft.split, ...(start.payer === null ? [] : [start.payer]), ...(draft.payer === null ? [] : [draft.payer])])]

  const choices = (kind: Choice['kind'], keep: number | null) =>
    bundle.choices.filter((c) => c.kind === kind && (!c.is_archived || c.id === keep))
  const methods = choices('payment_method', start.method)
  const categories = choices('expense_category', start.category)
  const method = methods.find((c) => c.id === draft.method) ?? (draft.method === null ? undefined : methods[0])
  const category = categories.find((c) => c.id === draft.category)

  const items = allItems(bundle)
  const onDate = items.filter((x) => x.date === draft.date)
  const linked = items.find((x) => x.item.id === draft.item)?.item
  const itemChoices = (onDate.length ? onDate : items).slice(0, 12).map((x) => x.item)
  if (linked && !itemChoices.includes(linked)) itemChoices.push(linked)

  const n = draft.split.length
  const splitLabel = n === who.length && n > 1 ? `모두 ${n}명` : draft.split.map(nameOf).join(', ')
  const each = () => {
    const value = amount / n
    const shown = Number(value.toFixed(cur.decimals))
    return `한 사람 ${Math.abs(shown - value) > 1e-9 ? '약 ' : ''}${money(shown, cur)}`
  }
  const payerName = draft.payer === null ? '누가' : nameOf(draft.payer)

  // 새로 적을 때는 고른 것(낸 사람, 수단)만으로는 묻지 않는다. "저장하고 하나 더" 뒤에도 그대로 남아 있다.
  const unsaved = opened
    ? gone || JSON.stringify(draft) !== JSON.stringify(start)
    : (['amount', 'title', 'memo', 'base'] as const).some((k) => draft[k].trim() && draft[k] !== start[k])

  // --- 고르기 ---------------------------------------------------------------
  const toggle = (field: Field) => {
    setOpen((f) => (f === field ? null : field))
    setAdding(null)
    setRevive(null)
    setText('')
  }
  const focusSay = (field: string) =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-fk="so-${field}"]`)?.focus({ preventScroll: true }))
  const pick = (patch: Partial<Draft>) => {
    set(patch)
    const field = open
    setOpen(null)
    setAdding(null)
    setText('')
    if (field) focusSay(field)
  }
  const toggleAdding = (kind: NonNullable<typeof adding>) => {
    setAdding((a) => (a === kind ? null : kind))
    setRevive(null)
    setText('')
  }

  const pickCurrency = (code: string) => {
    if (code === draft.currency) return pick({})
    const next = curOf(bundle.currencies, code)
    pick({ currency: code, rateText: null, base: '', amount: next.decimals ? draft.amount : draft.amount.split('.')[0] })
  }

  const addCurrency = async (code: string) => {
    if (addBusy) return
    setAddBusy(true)
    const done = await save(() => createCurrency({ code, name: SHORT_NAMES[code] ?? code }))
    setAddBusy(false)
    if (done.ok) pick({ currency: code, rateText: null, base: '', amount: done.value.decimals ? draft.amount : draft.amount.split('.')[0] })
  }

  const togglePerson = (id: number) => {
    if (!draft.split.includes(id)) return set({ split: [...draft.split, id].sort((a, b) => a - b) })
    if (n === 1) return say('한 명은 골라야 해요.')
    set({ split: draft.split.filter((x) => x !== id) })
  }

  const putPerson = (id: number, to: 'payer' | 'split') => {
    setRevive(null)
    setAdding(null)
    setText('')
    if (to === 'payer') pick({ payer: id })
    else set({ split: [...new Set([...draft.split, id])].sort((a, b) => a - b) })
  }

  const addPersonBy = async (to: 'payer' | 'split', work: () => Promise<number>) => {
    if (addBusy) return
    setAddBusy(true)
    const done = await save(work)
    setAddBusy(false)
    if (done.ok && mounted.current) putPerson(done.value, to)
  }

  const join = async (id: number) => {
    await setParticipants(bundle.trip.id, [...new Set([...bundle.participants, id])])
    return id
  }
  const createNew = (name: string, to: 'payer' | 'split') =>
    addPersonBy(to, async () => (await createPerson({ name, trip_id: bundle.trip.id })).id)

  const addPerson = (to: 'payer' | 'split') => {
    const name = text.trim()
    if (!name) return
    const same = bundle.people.filter((p) => p.name.trim().toLowerCase() === name.toLowerCase())
    const active = same.find((p) => !p.is_archived)
    if (active) {
      if (who.includes(active.id)) return putPerson(active.id, to)
      return void addPersonBy(to, () => join(active.id))
    }
    if (same.length) return setRevive({ id: same[0].id, name: same[0].name, to })
    void createNew(name, to)
  }

  const addChoice = async (kind: 'payment_method' | 'expense_category') => {
    const name = text.trim()
    if (!name || addBusy) return
    const exists = bundle.choices.find((c) => c.kind === kind && !c.is_archived && c.name === name)
    let id = exists?.id
    if (id === undefined) {
      setAddBusy(true)
      const done = await save(() => createChoice({ kind, name }))
      setAddBusy(false)
      if (!done.ok) return
      id = done.value.id
    }
    pick(kind === 'payment_method' ? { method: id } : { category: id, autoCategory: false })
  }

  // --- 빠른 내용 -------------------------------------------------------------
  const quick: { text: string; item: number | null }[] = []
  if (todayIndex >= 0) {
    const todayItems = items.filter((x) => x.date === localDate()).map((x) => x.item)
    const visited = [...todayItems].sort((a, b) => (a.visited_at ?? '').localeCompare(b.visited_at ?? '')).filter((i) => i.visited_at).at(-1)
    const next = findNextPlace(bundle.days)
    for (const item of [visited, next]) if (item) quick.push({ text: item.title, item: item.id })
  }
  const words = todayIndex >= 0 || status.phase === 'past' ? ['점심', '편의점', '지하철', '카페', '저녁'] : ['여행자보험', '유심', '교통 패스', '입장권 예매', '환전 수수료']
  quick.push(...words.map((w) => ({ text: w, item: null })))

  const autoFor = (title: string, item: number | null) => {
    if (!draft.autoCategory) return {}
    const found = items.find((x) => x.item.id === item)?.item
    return { category: (found && itemCategory(bundle.choices, found)) ?? guessCategory(bundle.choices, title) }
  }

  // --- 저장 -----------------------------------------------------------------
  const check = (): { field: 'amount' | 'base' | 'rate' | 'title'; text: string } | null => {
    if (!parsed.ok || parsed.value <= 0) {
      const reason = parsed.ok ? 'empty' : parsed.reason
      if (reason === 'too_many_decimals') {
        return { field: 'amount', text: cur.decimals ? `${cur.name}${josa(cur.name, '은', '는')} 소수점 ${cur.decimals}자리까지 적어 주세요.` : `${cur.name}${josa(cur.name, '은', '는')} 소수점 없이 적어 주세요.` }
      }
      if (reason === 'too_large') return { field: 'amount', text: '금액이 너무 커요.' }
      return { field: 'amount', text: reason === 'not_a_number' ? '금액은 숫자로 적어 주세요.' : '금액을 적어 주세요.' }
    }
    if (foreign && draft.base.trim() && chargedValue === null) return { field: 'base', text: `카드 금액을 ${base.name} 단위의 숫자로 적어 주세요.` }
    if (foreign && draft.rateText?.trim() && !(rate !== null && rate > 0 && rate <= 1e9)) return { field: 'rate', text: '환율은 0보다 큰 숫자로 적어 주세요.' }
    if (!draft.title.trim() && !category) return { field: 'title', text: '무엇에 썼는지 적어 주세요.' }
    return null
  }

  const createInput = (): ExpenseInput => {
    clientId.current ??= crypto.randomUUID()
    return {
      client_id: clientId.current,
      title: draft.title.trim() || category!.name,
      amount,
      currency: draft.currency,
      ...(!foreign ? {} : chargedValue !== null ? { base_amount: chargedValue } : rate !== null ? { fx_rate: rate, fx_source: draft.rateText === null ? ('auto' as const) : ('manual' as const) } : {}),
      spent_on: draft.date,
      payer_id: draft.payer,
      share_person_ids: draft.split,
      payment_method_id: method?.id ?? null,
      category_id: category?.id ?? null,
      memo: draft.memo.trim() || null,
      ...(leg ? { leg } : { itinerary_item_id: draft.item }),
    }
  }

  /** 바뀐 것만 보낸다. `back`은 되돌릴 때 보낼 앞의 값 */
  const editPatch = (o: Expense) => {
    const patch: ExpensePatch = {}
    const back: ExpensePatch = {}
    const put = <K extends keyof ExpensePatch>(key: K, next: ExpensePatch[K], prev: ExpensePatch[K]) => {
      patch[key] = next
      back[key] = prev
    }
    const title = draft.title.trim() || category!.name
    if (title !== o.title) put('title', title, o.title)
    if (draft.date !== o.spent_on) put('spent_on', draft.date, o.spent_on)
    if (draft.payer !== o.payer_id) put('payer_id', draft.payer, o.payer_id)
    const before = o.shares.map((s) => s.person_id)
    if ([...draft.split].sort().join() !== [...before].sort().join()) put('share_person_ids', draft.split, before)
    if (draft.method !== start.method) put('payment_method_id', method?.id ?? null, o.payment_method_id)
    if (draft.category !== start.category) put('category_id', category?.id ?? null, o.category_id)
    if ((draft.memo.trim() || null) !== o.memo) put('memo', draft.memo.trim() || null, o.memo)
    if (draft.item !== start.item) put('itinerary_item_id', draft.item, o.itinerary_item_id)

    const currencyChanged = draft.currency !== o.currency
    const amountChanged = amount !== o.amount
    const baseChanged = draft.base !== start.base || currencyChanged
    const moneyChanged = amountChanged || currencyChanged || baseChanged || draft.rateText !== null
    if (amountChanged || currencyChanged) patch.amount = amount
    if (currencyChanged) patch.currency = draft.currency
    if (foreign && moneyChanged) {
      if (chargedValue !== null) patch.base_amount = chargedValue
      else if (currencyChanged || draft.rateText !== null || baseChanged) {
        if (rate !== null) {
          patch.fx_rate = rate
          patch.fx_source = draft.rateText === null && !stored ? 'auto' : 'manual'
        } else if (!currencyChanged) patch.fx_rate = null
      }
    }
    if ('amount' in patch || 'currency' in patch || 'fx_rate' in patch || 'base_amount' in patch) {
      back.amount = o.amount
      back.currency = o.currency
      if (o.fx_source === 'charged') back.base_amount = o.base_amount
      else if (o.fx_source !== 'same') {
        back.fx_rate = o.fx_rate
        if (o.fx_rate !== null) back.fx_source = o.fx_source === 'auto' ? 'auto' : 'manual'
      }
    }
    return { patch, back }
  }

  const remember = () => {
    write(currencyKey(bundle.trip.id), draft.currency)
    if (method) write(methodKey, String(method.id))
  }

  const submit = async (again: boolean) => {
    if (sending.current || blocked()) return
    const bad = check()
    if (bad) {
      setError(bad)
      if (bad.field === 'base' || bad.field === 'rate') setOpen('rate')
      requestAnimationFrame(() => ({ amount: amountRef, base: baseRef, rate: rateRef, title: titleRef })[bad.field].current?.focus())
      return
    }
    const title = draft.title.trim() || category!.name
    const edit = original ? editPatch(original) : null
    if (edit && !Object.keys(edit.patch).length) return close()
    const input = edit ? null : createInput()
    sending.current = true
    setBusy(true)
    const done = await save(() => (original ? orGone(updateExpense(original.id, edit!.patch)) : createExpense(bundle.trip.id, input!)))
    sending.current = false
    setBusy(false)
    if (!done.ok) return
    if (done.value === GONE) return setGone(true)
    remember()
    const id = done.value.id
    const wrote = `${cut(title)} ${money(amount, cur)} 적었어요`
    if (again) {
      clientId.current = null
      set({ amount: '', title: '', category: null, autoCategory: true, base: '', memo: '', item: null })
      setOpen(null)
      amountRef.current?.focus()
      say(`${wrote}. 이어서 적어 주세요.`)
      return
    }
    if (mounted.current) close()
    show(
      original
        ? { text: '고쳤어요', undo: async () => (await save(() => updateExpense(id, edit!.back))).ok }
        : { text: wrote, undo: async () => (await save(() => deleteExpense(id))).ok },
    )
  }

  const erase = async () => {
    if (!original || blocked()) return
    if ((await remove('expense', original.id, original.title)) && mounted.current) close()
  }

  const personChips = (to: 'payer' | 'split') => (
    <>
      <Chips label={to === 'payer' ? '낸 사람' : '함께 나눌 사람'}>
        {who.map((id) =>
          to === 'payer' ? (
            <Chip key={id} pressed={draft.payer === id} onClick={() => pick({ payer: id })}>
              {nameOf(id)}
            </Chip>
          ) : (
            <Chip key={id} pressed={draft.split.includes(id)} onClick={() => togglePerson(id)}>
              {draft.split.includes(id) && <Icon name="check" size={18} />}
              {nameOf(id)}
            </Chip>
          ),
        )}
        {!bundle.shared_edit && <AddChip pressed={adding === to} onClick={() => toggleAdding(to)} />}
      </Chips>
      {adding === to && <AddRow label="이름" value={text} onChange={(v) => { setText(v); setRevive(null) }} onAdd={() => addPerson(to)} busy={addBusy} />}
      {revive?.to === to && (
        <div role="group" aria-label="예전에 함께 간 사람" className="mt-2 rounded-ctl bg-ground p-3">
          <p className="text-15">예전에 함께 간 {cut(revive.name, 8)}인가요?</p>
          <div className="mt-2 flex gap-2 *:flex-1">
            <Button onClick={() => void createNew(revive.name, to)}>아니요, 새 사람</Button>
            <Button variant="primary" onClick={() => void addPersonBy(to, async () => join((await updatePerson(revive.id, { is_archived: false })).id))}>
              네, 맞아요
            </Button>
          </div>
        </div>
      )}
    </>
  )

  const errorLine = (field: string) =>
    error?.field === field && (
      <p id={`sp-${field}-error`} role="alert" className="mt-2 text-14 font-bold text-red">
        {error.text}
      </p>
    )
  const invalid = (field: string) =>
    error?.field === field ? { 'aria-invalid': true, 'aria-describedby': `sp-${field}-error` } : {}

  const liveCurrencies = bundle.currencies.filter((c) => !c.is_archived || c.code === draft.currency)

  return (
    <Sheet
      title={leg ? (original ? '이동 비용 수정' : '이동 비용 추가') : original ? '지출 고치기' : '지출 적기'}
      sub={leg ? '저장하면 지출과 정산에 반영돼요.' : undefined}
      unsaved={unsaved}
      initialFocus={original ? curRef : amountRef}
      onSubmit={() => void submit(false)}
      footer={
        <>
          {!leg && !original && !gone && (
            <Button locked={locked} disabled={busy} onClick={() => void submit(true)}>
              저장하고 하나 더
            </Button>
          )}
          <Button type="submit" variant="primary" locked={locked} busy={busy}>
            {busy ? '저장하는 중' : gone ? '새로 적기' : '저장'}
          </Button>
        </>
      }
    >
      {gone && <p role="alert" className="mb-3 rounded-ctl border-[1.5px] border-ink p-3">지워진 지출이에요. 적은 내용은 "새로 적기"로 다시 올릴 수 있어요.</p>}
      <div className="flex items-center gap-2 border-b-2 border-field pb-1.5 focus-within:border-b-4 focus-within:border-ink focus-within:pb-1">
        <button
          ref={curRef}
          type="button"
          data-fk="so-cur"
          aria-expanded={open === 'cur'}
          aria-label={`돈 종류: ${cur.name}`}
          onClick={() => toggle('cur')}
          className="flex min-h-12 shrink-0 items-center gap-1 rounded-ctl border-[1.5px] border-field pr-2 pl-3 font-bold aria-expanded:border-ink"
        >
          {cur.name}
          <Icon name="down" size={16} />
        </button>
        <input
          ref={amountRef}
          aria-label="금액"
          inputMode={cur.decimals ? 'decimal' : 'numeric'}
          enterKeyHint="next"
          maxLength={18}
          placeholder="0"
          autoComplete="off"
          value={draft.amount}
          onChange={(e) => set({ amount: tidyAmount(e.target.value, cur.decimals) })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || draft.title.trim()) return
            e.preventDefault()
            titleRef.current?.focus()
          }}
          className="min-h-14 w-full min-w-0 flex-1 bg-transparent text-right text-34 font-bold outline-none! placeholder:text-hint"
          {...invalid('amount')}
        />
      </div>
      {errorLine('amount')}
      <div className="flex min-h-11 items-center justify-end gap-2.5 text-right text-14">
        <output>{rateLine}</output>
        {foreign && (
          <TextButton data-fk="so-rate" aria-expanded={open === 'rate'} onClick={() => toggle('rate')}>
            환율
          </TextButton>
        )}
      </div>

      {open === 'cur' && (
        <Picker>
          <Chips label="돈 종류">
            {liveCurrencies.map((c) => (
              <Chip key={c.code} pressed={c.code === draft.currency} onClick={() => pickCurrency(c.code)}>
                {c.name}
              </Chip>
            ))}
            {!bundle.shared_edit && <AddChip pressed={adding === 'cur'} onClick={() => toggleAdding('cur')}>
              다른 돈
            </AddChip>}
          </Chips>
          {adding === 'cur' && (
            <div className="mt-3">
              <Chips label="더할 돈">
                {CURRENCIES.filter((c) => !liveCurrencies.some((x) => x.code === c.code)).map((c) => (
                  <Chip key={c.code} pressed={false} disabled={addBusy} onClick={() => void addCurrency(c.code)}>
                    {SHORT_NAMES[c.code] ?? c.name}
                  </Chip>
                ))}
              </Chips>
            </div>
          )}
        </Picker>
      )}
      {open === 'rate' && foreign && (
        <Picker>
          <label htmlFor="sp-rate" className="mb-2 block text-14 font-bold">
            {num(cur.per)}
            {cur.name}
            {josa(cur.name, '은', '는')} 몇 {base.name}인가요?
          </label>
          <input ref={rateRef} id="sp-rate" inputMode="decimal" maxLength={14} autoComplete="off" className={inputClass} value={rateValue} onChange={(e) => set({ rateText: e.target.value })} {...invalid('rate')} />
          {errorLine('rate')}
          {today !== null && rate !== Number(today.toPrecision(10)) && (
            <Chip
              className="mt-2"
              onClick={() => set({ rateText: String(Number((today * cur.per).toFixed(4))), base: '' })}
            >
              오늘 환율 넣기, {num(cur.per)}
              {cur.name} = {num(today * cur.per, 1)}
              {base.name}
            </Chip>
          )}
          <label htmlFor="sp-base" className="mt-4 mb-2 block text-14 font-bold">
            카드 명세서에 찍힌 {base.name}화 금액
          </label>
          <input ref={baseRef} id="sp-base" inputMode={base.decimals ? 'decimal' : 'numeric'} maxLength={18} autoComplete="off" placeholder="알면 적어 주세요. 환율보다 먼저 써요" className={inputClass} value={draft.base} onChange={(e) => set({ base: tidyAmount(e.target.value, base.decimals) })} {...invalid('base')} />
          {errorLine('base')}
        </Picker>
      )}

      <input
        ref={titleRef}
        aria-label="내용"
        placeholder="무엇에 썼나요?"
        maxLength={150}
        autoComplete="off"
        enterKeyHint="done"
        className={inputClass}
        value={draft.title}
        onChange={(e) => set({ title: e.target.value, ...autoFor(e.target.value, draft.item) })}
        {...invalid('title')}
      />
      {errorLine('title')}
      {!leg && !original && !draft.title && (
        <div className="mt-2">
          <ChipRow scroll label="자주 쓰는 내용">
            {quick.map((q) => (
              <Chip
                key={`${q.item}:${q.text}`}
                className="px-3! text-14!"
                onClick={() => {
                  set({ title: q.text, item: q.item, ...autoFor(q.text, q.item) })
                  if (!amount) amountRef.current?.focus()
                }}
              >
                {cut(q.text, 14)}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}

      <div className="mt-4 border-t border-line">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-1.5">
          <Say name="payer" open={open === 'payer'} ghost={draft.payer === null} onClick={() => toggle('payer')}>
            {payerName}
          </Say>
          {draft.payer !== null && josa(payerName, '이', '가')}
          <Say name="method" open={open === 'method'} ghost={!method} onClick={() => toggle('method')}>
            {method?.name ?? '수단 고르기'}
          </Say>
          {method ? ro(method.name) : ''} 냈어요
        </p>
        {open === 'payer' && <Picker>{personChips('payer')}</Picker>}
        {open === 'method' && (
          <Picker>
            <Chips label="결제 수단">
              {methods.map((c) => (
                <Chip key={c.id} pressed={method?.id === c.id} onClick={() => pick({ method: c.id })}>
                  {c.name}
                </Chip>
              ))}
              {!bundle.shared_edit && <AddChip pressed={adding === 'method'} onClick={() => toggleAdding('method')} />}
            </Chips>
            {adding === 'method' && <AddRow label="예: 여행 카드" value={text} onChange={setText} onAdd={() => void addChoice('payment_method')} busy={addBusy} />}
            {!bundle.shared_edit && methods.some((c) => c.key === null && !c.is_archived) && (
              <TextButton className="mt-1" onClick={() => choicesSheet.open('method')}>
                추가한 수단 고치기
              </TextButton>
            )}
          </Picker>
        )}

        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-1.5">
          <Say name="split" open={open === 'split'} onClick={() => toggle('split')}>
            {splitLabel}
          </Say>
          {n > 1 ? `${josa(splitLabel, '이', '가')} 똑같이 나눠요` : ' 몫이에요'}
          <small className="ml-auto text-14">{n > 1 && amount > 0 ? each() : ''}</small>
        </p>
        {open === 'split' && (
          <Picker>
            {personChips('split')}
            <p className="mt-2 text-13 text-ink-2">
              이 돈을 함께 나눌 사람만 켜 주세요.
              {n === 1 && draft.split[0] === draft.payer ? ' 지금은 혼자 쓴 돈이라 정산에 들어가지 않아요.' : ''}
            </p>
          </Picker>
        )}

        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-1.5">
          <Say name="cat" open={open === 'cat'} ghost={!category} label={category ? `종류: ${category.name}` : undefined} onClick={() => toggle('cat')}>
            {category?.name ?? '종류'}
          </Say>
          <Say name="date" open={open === 'date'} onClick={() => toggle('date')}>
            {dateLabel(draft.date)}
          </Say>
          {!leg && !original && (
            <Say name="item" open={open === 'item'} ghost={!linked} onClick={() => toggle('item')}>
              {linked ? cut(linked.title, 9) : '장소'}
            </Say>
          )}
          <Say name="memo" open={open === 'memo'} ghost={!draft.memo} onClick={() => toggle('memo')}>
            {draft.memo ? '메모 있음' : '메모'}
          </Say>
        </p>
        {open === 'cat' && (
          <Picker>
            <Chips label="종류">
              {categories.map((c) => (
                <Chip key={c.id} pressed={category?.id === c.id} onClick={() => pick({ category: c.id, autoCategory: false })}>
                  <Icon name={iconName(c.icon)} />
                  {c.name}
                </Chip>
              ))}
              {!bundle.shared_edit && <AddChip pressed={adding === 'cat'} onClick={() => toggleAdding('cat')} />}
            </Chips>
            {adding === 'cat' && <AddRow label="예: 유심" value={text} onChange={setText} onAdd={() => void addChoice('expense_category')} busy={addBusy} />}
            {!bundle.shared_edit && categories.some((c) => c.key === null && !c.is_archived) && (
              <TextButton className="mt-1" onClick={() => choicesSheet.open('cat')}>
                추가한 종류 고치기
              </TextButton>
            )}
          </Picker>
        )}
        {open === 'date' && (
          <Picker>
            <Chips label="날짜">
              <Chip pressed={draft.date === localDate()} onClick={() => pick({ date: localDate() })}>
                오늘
              </Chip>
              <Chip pressed={draft.date === addDays(localDate(), -1)} onClick={() => pick({ date: addDays(localDate(), -1) })}>
                어제
              </Chip>
              <input type="date" aria-label="날짜 고르기" className={cx(inputClass, 'w-auto!')} value={draft.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
            </Chips>
          </Picker>
        )}
        {open === 'item' && (
          <Picker>
            <Chips label="장소">
              <Chip pressed={!linked} onClick={() => pick({ item: null })}>
                연결 안 함
              </Chip>
              {itemChoices.map((item) => (
                <Chip key={item.id} pressed={draft.item === item.id} onClick={() => pick({ item: item.id })}>
                  {cut(item.title, 14)}
                </Chip>
              ))}
            </Chips>
          </Picker>
        )}
        {open === 'memo' && (
          <Picker>
            <textarea autoFocus aria-label="메모" placeholder="메모" rows={2} maxLength={500} className={cx(inputClass, 'resize-none')} value={draft.memo} onChange={(e) => set({ memo: e.target.value })} />
          </Picker>
        )}
      </div>
      {original && (
        <div className="mt-2 flex flex-col items-start border-t border-line pt-2">
          <TextButton icon="link" locked={locked} disabled={busy} onClick={() => {
            if (blocked()) return
            if (unsaved) return say('먼저 고친 내용을 저장한 뒤 연결해 주세요.')
            swap('linkexpense', `expense:${original.id}`)
          }}>
            {leg ? '이동 구간 연결 변경' : linked ? `일정 연결 변경 · ${cut(linked.title, 12)}` : '기존 일정 연결'}
          </TextButton>
          <TextButton danger icon="trash" locked={locked} onClick={() => void erase()}>
            이 지출 지우기
          </TextButton>
        </div>
      )}
    </Sheet>
  )
}

