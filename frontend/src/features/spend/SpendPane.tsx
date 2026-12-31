/** 지출 탭(명세 6.9). 합계와 정산은 서버 `expense_summary`를 그대로 보인다. PC는 5:7 두 칸. */
import type { CSSProperties, ReactNode } from 'react'
import { TextButton } from '../../components/ui/Button'
import { Segmented } from '../../components/ui/Chip'
import { Icon } from '../../components/ui/Icon'
import { Dock, Pane } from '../../components/ui/Layout'
import { Empty, Gap } from '../../components/ui/Row'
import { PaySign } from '../../components/ui/StationSign'
import { DayNo, PersonTag } from '../../components/ui/Tags'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { longDate, monthDay } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { cut, josa } from '../../lib/korean'
import { iconName } from '../../lib/marks'
import { daysBetween } from '../../lib/travelCalc'
import type { Expense } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { baseMoney, curOf, money } from './money'

type By = 'date' | 'cat' | 'who' | 'method'

interface Group {
  key: string
  name: string
  total: number
  sub?: string
  head?: ReactNode
  list: Expense[]
}

export function SpendPane() {
  const spend = useBackLayer('spend')
  const people = useBackLayer('people')
  const desktop = useIsDesktop()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const { bundle, tripId, days } = useTrip()
  const [by, setBy] = useTripState<By>('spend.by', 'date')
  const [openKey, setOpenKey] = useTripState<string>('spend.open', '')
  const [calc, setCalc] = useTripState('spend.calc', false)

  const { expenses, expense_summary: summary } = bundle
  const won = baseMoney(bundle)
  const person = new Map(bundle.people.map((p) => [p.id, p]))
  const nameOf = (id: number) => cut(person.get(id)?.name ?? '모르는 사람', 8)
  const choice = new Map(bundle.choices.map((c) => [c.id, c]))

  const openSpend = (id?: number) => !blocked() && spend.open(id === undefined ? undefined : String(id))

  // --- 정산 -------------------------------------------------------------------
  const { no_payer: noPayer, no_rate: noRate } = summary.excluded
  const missing = [
    noPayer.count ? `낸 사람을 안 적은 ${noPayer.count}건` : '',
    noRate.count ? `환율이 없는 ${noRate.count}건` : '',
  ].filter(Boolean)
  const firstMissing = expenses.find((e) => e.base_amount === null) ?? expenses.find((e) => e.payer_id === null)
  const foreign = summary.by_currency.some((c) => c.currency !== summary.base_currency)
  const transfers = summary.transfers

  const settle = (
    <section className="px-5 pt-3 pb-4 md:pt-5.5">
      <h2 className="text-16 font-bold">모두 쓴 돈</h2>
      <p className="mt-0.5 text-28 font-bold">{won(summary.total)}</p>
      {foreign && (
        <p className="text-14 text-ink-2">
          {summary.by_currency.map((c) => money(c.amount, curOf(bundle.currencies, c.currency))).join(', ')}
        </p>
      )}
      {transfers.length > 0 ? (
        <>
          <div className="mt-3.5 grid gap-2.5">
            {transfers.map((t) => (
              <PaySign key={`${t.from_person_id}-${t.to_person_id}`} from={nameOf(t.from_person_id)} to={nameOf(t.to_person_id)} amount={won(t.amount)} />
            ))}
          </div>
          <p className="mt-1 text-14 text-ink-2">
            {transfers.length === 1
              ? `${nameOf(transfers[0].from_person_id)}${josa(nameOf(transfers[0].from_person_id), '이가', '가')} ${nameOf(transfers[0].to_person_id)}에게 보내면 정산이 끝나요.`
              : `이렇게 ${transfers.length}번 보내면 정산이 끝나요.`}
          </p>
        </>
      ) : (
        <p className="mt-1 text-14 text-ink-2">
          {expenses.length || viewer ? '지금은 주고받을 돈이 없어요.' : '지출을 적으면 누가 누구에게 얼마를 보내면 되는지 알려 드려요.'}
        </p>
      )}
      {expenses.length > 0 && (
        <>
          <TextButton aria-expanded={calc} onClick={() => setCalc(!calc)}>
            어떻게 계산했나요?
          </TextButton>
          {calc && (
            <>
              <div className="overflow-x-auto">
                <table className="mt-1 w-full border-collapse text-15">
                  <thead>
                    <tr className="text-13 text-ink-2 *:py-2 *:font-normal">
                      <th scope="col" className="text-left">사람</th>
                      <th scope="col" className="text-right">낸 돈</th>
                      <th scope="col" className="text-right">쓴 몫</th>
                      <th scope="col" className="text-right">차이</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.people.map((p) => (
                      <tr key={p.person_id} className="border-t border-line *:py-2 [&_td]:pl-2.5 [&_td]:text-right [&_td]:whitespace-nowrap narrow:text-14 narrow:[&_td]:pl-1.5">
                        <th scope="row" className="text-left">
                          {nameOf(p.person_id)}
                          {!p.in_trip && <small className="block text-13 font-normal text-ink-2">뺀 사람</small>}
                        </th>
                        <td>{won(p.paid)}</td>
                        <td>{won(p.share)}</td>
                        <td>
                          {p.net > 0 ? '+' : ''}
                          {won(p.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-13 text-ink-2">
                차이가 마이너스인 사람이 보내고, 플러스인 사람이 받아요. {curOf(bundle.currencies, summary.base_currency).name}으로 바꿀 때는 적을 때 저장한 환율을 써요.
              </p>
            </>
          )}
        </>
      )}
    </section>
  )

  const notes = (
    <>
      {viewer && missing.length > 0 && <p className="bg-ground px-5 py-3 text-14 leading-snug">{missing.join('과 ')}은 정산에서 뺐어요.</p>}
      {!viewer && missing.length > 0 && firstMissing && (
        <button type="button" onClick={() => openSpend(firstMissing.id)} className="flex min-h-13 w-full items-center gap-2 bg-ground px-5 py-1 text-left text-14 leading-snug">
          <span className="flex-1">{missing.join('과 ')}은 정산에서 뺐어요.</span>
          <b>채우기</b>
          <Icon name="right" size={18} />
        </button>
      )}
      <div className="flex min-h-14 flex-wrap items-center gap-1.5 border-t border-line px-5 py-1 text-14">
        <span>함께</span>
        {bundle.participants.map((id) => (
          <PersonTag key={id} name={person.get(id)?.name ?? '모르는 사람'} />
        ))}
        {!bundle.shared_edit && <TextButton className="ml-auto" locked={locked} onClick={() => !blocked() && people.open(String(tripId))}>
          사람 추가·고치기
        </TextButton>}
      </div>
    </>
  )

  // --- 목록 -------------------------------------------------------------------
  const start = bundle.trip.start_date
  const byKey = (key: (e: Expense) => string) => {
    const map = new Map<string, Expense[]>()
    for (const e of expenses) {
      const k = key(e)
      const list = map.get(k)
      if (list) list.push(e)
      else map.set(k, [e])
    }
    return map
  }

  let groups: Group[]
  if (by === 'date') {
    const early = (date: string) => start !== null && date < start
    const amounts = new Map(summary.by_date.map((d) => [d.date, d.amount]))
    // 화면에서 더하는 것은 "여행 전" 하나뿐이다(13.5).
    const before = summary.by_date.filter((d) => early(d.date)).reduce((sum, d) => sum + d.amount, 0)
    groups = [...byKey((e) => (early(e.spent_on) ? '' : e.spent_on))]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, list]) => {
        const day = days.findIndex((d) => d.date === key)
        return {
          key,
          list,
          total: key ? (amounts.get(key) ?? 0) : before,
          name: key ? longDate(key) : '여행 전',
          head: day >= 0 ? <DayNo no={day + 1} color={dayColor(day)} /> : <Icon name="cal" size={22} />,
        }
      })
  } else if (by === 'who') {
    const map = byKey((e) => (e.payer_id === null ? '' : String(e.payer_id)))
    groups = [...map]
      .map(([key, list]) => {
        const p = summary.people.find((x) => String(x.person_id) === key)
        const name = key ? nameOf(Number(key)) : ''
        return {
          key,
          list,
          total: key ? (p?.paid ?? 0) : noPayer.amount,
          name: key ? `${name}${josa(name, '이가', '가')} 낸 돈` : '낸 사람을 안 적음',
          sub: p ? `쓴 몫은 ${won(p.share)}` : undefined,
        }
      })
      .sort((a, b) => b.total - a.total)
  } else {
    const totals = by === 'cat' ? summary.by_category : summary.by_payment_method
    const map = byKey((e) => String((by === 'cat' ? e.category_id : e.payment_method_id) ?? ''))
    groups = [...map]
      .map(([key, list]) => {
        const c = key ? choice.get(Number(key)) : undefined
        return {
          key,
          list,
          total: totals.find((t) => String(t.choice_id ?? '') === key)?.amount ?? 0,
          name: c?.name ?? (by === 'cat' ? '종류 없음' : '수단 없음'),
          head: by === 'cat' ? <Icon name={iconName(c?.icon)} size={22} /> : undefined,
        }
      })
      .sort((a, b) => b.total - a.total)
  }
  const max = Math.max(1, ...groups.map((g) => g.total))

  const line = (e: Expense) => {
    const cur = curOf(bundle.currencies, e.currency)
    const shares = e.shares.map((s) => s.person_id)
    const split = shares.length !== 1 ? `${shares.length}명이 나눔` : shares[0] === e.payer_id ? '혼자 쓴 돈' : `${nameOf(shares[0])} 몫`
    const day = start ? daysBetween(start, e.spent_on) : -1
    const meta = [
      by === 'date' ? (start && e.spent_on < start ? monthDay(e.spent_on) : '') : start && day >= 0 ? `${day + 1}일차` : monthDay(e.spent_on),
      by === 'who' ? '' : e.payer_id === null ? '낸 사람 없음' : nameOf(e.payer_id),
      by === 'method' ? '' : (choice.get(e.payment_method_id ?? 0)?.name ?? ''),
      split,
    ].filter(Boolean)
    const inside = (
      <>
        {(by === 'date' || by !== 'cat') && <Icon name={iconName(choice.get(e.category_id ?? 0)?.icon)} size={22} className="text-ink-2" />}
        <span className="min-w-0 flex-1">
          <span className="block leading-snug">{e.title}</span>
          <small className="block text-13 text-ink-2">{meta.join(', ')}</small>
          {viewer && e.memo && <small className="block text-13 break-words whitespace-pre-wrap">{e.memo}</small>}
        </span>
        <span className="shrink-0 text-right whitespace-nowrap">
          <b className="block leading-snug">{money(e.amount, cur)}</b>
          {e.currency !== summary.base_currency && (
            <small className="block text-13 text-ink-2">{e.base_amount === null ? '환율 없음' : won(e.base_amount)}</small>
          )}
        </span>
      </>
    )
    const row = 'flex min-h-15 w-full items-center gap-3 border-t border-line px-5 py-2 text-left'
    return (
      <li key={e.id}>
        {viewer ? (
          <div className={row}>{inside}</div>
        ) : (
          <button type="button" onClick={() => openSpend(e.id)} className={`${row} hover:bg-ground focus-visible:-outline-offset-3`}>
            {inside}
          </button>
        )}
      </li>
    )
  }

  const list = expenses.length ? (
    <>
      <Segmented
        label="묶어서 보기"
        className="mx-5 mt-3 mb-2 md:mt-5.5"
        value={by}
        onChange={(v) => {
          setBy(v)
          setOpenKey('')
        }}
        options={[
          { value: 'date', label: '날짜' },
          { value: 'cat', label: '종류' },
          { value: 'who', label: '사람' },
          { value: 'method', label: '수단' },
        ]}
      />
      {groups.map((g) => {
        if (by === 'date') {
          return (
            <section key={g.key}>
              <h3 className="flex min-h-14 items-center gap-2.5 border-t border-line bg-ground px-5 py-3">
                {g.head}
                <span className="min-w-0 flex-1 font-bold">{g.name}</span>
                <b>{won(g.total)}</b>
              </h3>
              <ul>{g.list.map(line)}</ul>
            </section>
          )
        }
        const id = g.key || 'none'
        const open = openKey === id
        return (
          <section key={id}>
            <button type="button" aria-expanded={open} onClick={() => setOpenKey(open ? '' : id)} className="flex min-h-14 w-full flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line px-5 py-3 text-left hover:bg-ground focus-visible:-outline-offset-3">
              {g.head}
              <span className="min-w-0 flex-1">
                <b className="block">{g.name}</b>
                {g.sub && <small className="block text-13 text-ink-2">{g.sub}</small>}
              </span>
              <b>{won(g.total)}</b>
              <Icon name={open ? 'up' : 'down'} size={18} className="text-ink-2" />
              <span aria-hidden="true" className="h-1.5 w-full basis-full bg-ground">
                <i className="block h-full w-(--w) bg-ink" style={{ '--w': `${g.total ? Math.max(1, Math.round((g.total / max) * 100)) : 0}%` } as CSSProperties} />
              </span>
            </button>
            {open && <ul>{g.list.map(line)}</ul>}
          </section>
        )
      })}
    </>
  ) : (
    <Empty title="아직 적은 지출이 없어요">{!viewer && '금액과 내용만 적으면 돼요.'}</Empty>
  )

  const dock = <Dock label="지출 적기" locked={locked} onClick={() => openSpend()} />

  if (desktop) {
    return (
      <div className="mx-auto grid min-h-0 w-full max-w-[1180px] flex-1 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] grid-rows-[minmax(0,1fr)]">
        <Pane label="정산">
          {settle}
          {notes}
        </Pane>
        <Pane label="지출 목록" dock={dock} className="border-l border-line">
          {list}
        </Pane>
      </div>
    )
  }
  return (
    <Pane label="지출" dock={dock}>
      {settle}
      {notes}
      <Gap />
      {list}
    </Pane>
  )
}
