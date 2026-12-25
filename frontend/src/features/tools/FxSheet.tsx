import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { TextButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { Label, TextField } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { agoText } from '../../lib/dates'
import { localDate } from '../../lib/travelCalc'
import { CURRENCIES, crossRate, currencyLabel, fetchRates } from '../../lib/tools/exchangeRates'
import { useCurrencies } from '../home/queries'
import type { SheetViewProps } from '../shell/sheets'
import { useToolTrip } from './useToolTrip'

const NO_DECIMAL = new Set(['KRW', 'JPY', 'VND', 'IDR', 'LAK', 'KHR', 'HUF'])
const QUICK = [1000, 5000, 10000]
const TABLE = [1, 10, 100, 1000, 10000]

const name = (code: string) => CURRENCIES.find((c) => c.code === code)?.name ?? code

function grouped(raw: string): string {
  const [int, ...rest] = raw.replace(/[^0-9.]/g, '').split('.')
  const whole = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return rest.length ? `${whole}.${rest.join('').slice(0, 4)}` : whole
}

function amountText(value: number, code: string): string {
  const digits = NO_DECIMAL.has(code) ? (Math.abs(value) < 1 ? 2 : 0) : Math.abs(value) < 1 ? 4 : 2
  return `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: digits }).format(value)} ${code === 'KRW' ? '원' : code}`
}

export function FxSheet({ value }: SheetViewProps) {
  const { trip, country } = useToolTrip(value)
  const mine = useCurrencies().data
  const [amount, setAmount] = useState('1,000')
  const [picked, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState('KRW')
  const [manual, setManual] = useState('')
  const rates = useQuery({ queryKey: ['tools', 'fx'], queryFn: fetchRates, staleTime: 30 * 60 * 1000, retry: 1 })

  const local = trip?.local_currency && trip.local_currency !== 'KRW' ? trip.local_currency : country?.currency
  const from = picked ?? local ?? 'JPY'
  const chips = [...new Set([local, ...(mine?.filter((c) => !c.is_archived).map((c) => c.code) ?? ['JPY', 'USD']), from])].filter(
    (c): c is string => !!c && c !== 'KRW',
  )
  const table = rates.data?.rates
  const all = [...new Set([...CURRENCIES.map((c) => c.code).filter((c) => !table || c === 'KRW' || c in table), from, to])]

  const auto = table ? crossRate(table, from, to) : null
  const typed = Number(manual)
  const rate = auto ?? (typed > 0 ? typed : null)
  const number = Number(amount.replace(/,/g, '')) || 0

  const select = (label: string, id: string, current: string, set: (code: string) => void) => (
    <div className="min-w-0 flex-1">
      <Label htmlFor={id} className="mt-0">{label}</Label>
      <select id={id} className={inputClass} value={current} onChange={(e) => set(e.target.value)}>
        {all.map((c) => (
          <option key={c} value={c}>
            {currencyLabel(c)}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <Sheet
      title="환율 계산"
      sub={
        rate !== null
          ? `${amountText(from === 'JPY' || from === 'VND' ? 100 : 1, from)} = ${amountText(rate * (from === 'JPY' || from === 'VND' ? 100 : 1), to)}${auto === null ? ' (직접 적음)' : ''}`
          : rates.isLoading
            ? '환율을 불러오고 있어요'
            : '환율을 불러오지 못했어요'
      }
    >
      <ChipRow scroll label="바꿀 돈">
        {chips.map((c) => (
          <Chip key={c} pressed={c === from} onClick={() => setFrom(c)}>
            {name(c)}
          </Chip>
        ))}
      </ChipRow>
      <div className="mt-4">
        <TextField label={name(from)} inputMode="decimal" autoComplete="off" maxLength={14} value={amount} onChange={(e) => setAmount(grouped(e.target.value))} />
      </div>
      <ChipRow label="자주 쓰는 금액">
        {QUICK.map((q) => (
          <Chip key={q} className="mt-2" onClick={() => setAmount(grouped(String(q)))}>
            {q.toLocaleString('ko-KR')}
          </Chip>
        ))}
      </ChipRow>
      <p className="mt-3 min-h-11 text-28 font-bold break-words" aria-live="polite">
        {rate !== null ? amountText(number * rate, to) : '—'}
      </p>
      {!rates.isLoading && auto === null && (
        <TextField label={`환율 직접 적기 (1 ${from} = ? ${to})`} inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value.replace(/[^0-9.]/g, ''))} />
      )}
      {rates.isError && !rates.data && <TextButton onClick={() => void rates.refetch()}>환율 다시 불러오기</TextButton>}

      <div className="mt-4 flex items-end gap-2 narrow:flex-col narrow:items-stretch">
        {select('가진 돈', 'fx-from', from, setFrom)}
        {select('바꿀 돈', 'fx-to', to, setTo)}
      </div>
      <TextButton
        className="mt-1"
        onClick={() => {
          setFrom(to)
          setTo(from)
        }}
      >
        거꾸로 바꾸기
      </TextButton>

      {rate !== null && (
        <dl className="mt-3 divide-y divide-line border-y border-line text-15">
          {TABLE.map((n) => (
            <div key={n} className="flex justify-between gap-3 py-2">
              <dt className="text-ink-2">{amountText(n, from)}</dt>
              <dd className="text-right font-bold">{amountText(n * rate, to)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-3 text-13 text-ink-2">
        참고용 환율이에요. 실제 환전이나 카드 결제와는 달라요.
        {rates.data && ` 받은 때: ${agoText(localDate(new Date(rates.data.fetchedAt)))}${rates.data.offline ? ' (인터넷이 없어 저장해 둔 것)' : ''}.`}{' '}
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline">
          Rates By Exchange Rate API
        </a>
      </p>
    </Sheet>
  )
}
