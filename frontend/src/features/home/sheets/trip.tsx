/** `menu`, `confirm`, `edit`, `shrink`. `menu`, `confirm`, `edit`의 value는 여행 id */
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../../context/AuthContext'
import { API_BASE_URL } from '../../../api/client'
import { updateTrip, type TripUpdateInput } from '../../../api/trips'
import { Button } from '../../../components/ui/Button'
import { TextField, Label } from '../../../components/ui/Field'
import { inputClass } from '../../../components/ui/inputClass'
import { AnchorRow, Row, Rows } from '../../../components/ui/Row'
import { ConfirmSheet, Sheet } from '../../../components/ui/Sheet'
import { Loading } from '../../../components/ui/Status'
import { useBackLayer, useLayers } from '../../../hooks/useBackLayer'
import { useLeaveTo } from '../../../hooks/useLeaveTo'
import { useNotify } from '../../../hooks/useNotify'
import { useSave } from '../../../hooks/useSave'
import { goBack } from '../../../lib/backGuard'
import { longDate, nightsText, rangeText } from '../../../lib/dates'
import { daysBetween } from '../../../lib/travelCalc'
import type { TripBundle } from '../../../types/models'
import { paths } from '../../shell/paths'
import type { SheetViewProps } from '../../shell/sheets'
import { useTripOptional } from '../../shell/tripContext'
import { useCloseSheets } from '../../shell/useCloseSheets'
import { dateProblem } from '../dateProblem'
import { useCurrencies } from '../queries'
import { parseValue, useSheetTrip } from './common'

const placeCount = (bundle: TripBundle) => bundle.days.reduce((n, d) => n + d.items.length, 0)

export function MenuSheet({ value }: SheetViewProps) {
  const tripId = Number(value)
  const result = useSheetTrip(tripId)
  const { blocked, locked } = useSave({ readOnly: result.readOnly })
  const { say } = useNotify()
  const tools = useBackLayer('tools')
  const edit = useBackLayer('edit')
  const people = useBackLayer('people')
  const confirm = useBackLayer('confirm')
  const owner = useAuth().role === 'edit'
  const viewCode = useBackLayer('viewcode')
  const leaveTo = useLeaveTo()
  const bundle = result.data

  if (!bundle) {
    return (
      <Sheet title="여행">
        <Loading />
      </Sheet>
    )
  }
  const { trip } = bundle
  const range = rangeText(trip.start_date, trip.end_date)
  const names = bundle.participants.map((id) => bundle.people.find((p) => p.id === id)?.name).filter(Boolean)
  const guard = (work: () => void) => () => !blocked() && work()

  return (
    <Sheet title={trip.name} sub={range ? `${range}, ${nightsText(bundle.days.length || 1)}` : '날짜를 정하지 않았어요'}>
      <Rows className="-mx-5">
        <Row icon="tool" title="여행 도구" sub="환율, 회화, 긴급 연락처" onClick={() => tools.open(value)} />
        {owner && <>
        <Row icon="edit" title="이름과 날짜 고치기" sub="여행지에서 쓰는 돈도 여기서 골라요" locked={locked} onClick={guard(() => edit.open(value))} />
        <Row icon="people" title="함께 가는 사람" sub={names.join(', ')} locked={locked} onClick={guard(() => people.open(value))} />
        <Row icon="lock" title="공유용 코드" sub="지출 공개와 수정 권한을 설정해요" locked={locked} onClick={guard(() => viewCode.open(value))} />
        </>}
        <AnchorRow icon="cal" title="휴대폰 달력에 넣기" sub="일정을 달력 파일로 내보내요" href={`${API_BASE_URL}/api/trips/${tripId}/export.ics`} onClick={() => say('달력 파일을 내려받아요. 열면 휴대폰 달력에 들어가요.')} />
        {owner && <>
        <Row icon="copy" title="복사해서 새 여행 만들기" locked={locked} onClick={guard(() => leaveTo(paths.newTrip(tripId)))} />
        <Row icon="trash" title="여행 지우기" className="text-red" locked={locked} onClick={guard(() => confirm.open(value))} />
        </>}
      </Rows>
    </Sheet>
  )
}

export function ConfirmTripSheet({ value }: SheetViewProps) {
  const tripId = Number(value)
  const result = useSheetTrip(tripId)
  const inTrip = useTripOptional()
  const { locked } = useSave({ readOnly: result.readOnly })
  const { remove } = useNotify()
  const layers = useLayers()
  const fromList = (useLocation().state as { fromList?: boolean } | null)?.fromList
  const navigate = useNavigate()
  const leaveTo = useLeaveTo()
  const closeSheets = useCloseSheets()
  const bundle = result.data
  const name = bundle?.trip.name ?? ''

  const run = () => {
    // 먼저 화면을 나가야 "지워진 여행이에요"가 비치지 않는다.
    if (!inTrip) closeSheets()
    else if (fromList) goBack(navigate, layers.length + 1)
    else leaveTo(paths.list)
    void remove('trip', tripId, name)
  }

  return (
    <ConfirmSheet title="이 여행을 지울까요?" confirmLabel="지우기" danger locked={locked} onConfirm={run}>
      <p>
        <b>{name}</b>의 일정 {bundle ? placeCount(bundle) : 0}곳과 준비, 지출이 함께 지워져요. 바로 되돌리기를 누르면 되살릴 수 있어요.
      </p>
    </ConfirmSheet>
  )
}

export function EditTripSheet({ value }: SheetViewProps) {
  const tripId = Number(value)
  const result = useSheetTrip(tripId)
  if (!result.data) {
    return (
      <Sheet title="이름과 날짜 고치기">
        <Loading />
      </Sheet>
    )
  }
  return <EditForm bundle={result.data} readOnly={result.readOnly} />
}

/** 날수가 `n`일이 되면 마지막 날로 옮겨지는 장소 수. 1일차를 새 가는 날에 맞춰 차례로 옮긴다. */
function droppedCount(bundle: TripBundle, n: number) {
  const days = [...bundle.days].sort((a, b) => a.date.localeCompare(b.date))
  const { start_date, end_date } = bundle.trip
  return days
    .filter((day, i) => {
      if (!start_date || !end_date) return i >= n
      // 옛 기간 밖에 남아 있던 날은 옮겨지지 않는다.
      return day.date <= end_date && daysBetween(start_date, day.date) >= n
    })
    .reduce((sum, day) => sum + day.items.length, 0)
}

function EditForm({ bundle, readOnly }: { bundle: TripBundle; readOnly: boolean }) {
  const { trip } = bundle
  const [name, setName] = useState(trip.name)
  const [start, setStart] = useState(trip.start_date ?? '')
  const [end, setEnd] = useState(trip.end_date ?? '')
  const [currency, setCurrency] = useState(trip.local_currency ?? trip.currency)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { save, locked } = useSave({ readOnly })
  const { say } = useNotify()
  const shrink = useBackLayer('shrink')
  const closeSheets = useCloseSheets()
  const currencies = useCurrencies().data ?? bundle.currencies
  const dirty = name !== trip.name || start !== (trip.start_date ?? '') || end !== (trip.end_date ?? '') || currency !== (trip.local_currency ?? trip.currency)

  const submit = async () => {
    if (busy) return
    if (!name.trim()) return setError('여행 이름을 적어 주세요.')
    // 날짜를 정하지 않은 여행은 이름만 고칠 수도 있다.
    const undated = !start && !end && !trip.start_date && !trip.end_date
    const problem = undated ? '' : dateProblem(start, end)
    if (problem) return setError(problem)
    setError('')
    const input: TripUpdateInput = { name: name.trim(), local_currency: currency }
    const moved = !undated && (start !== trip.start_date || end !== trip.end_date)
    if (moved) Object.assign(input, { start_date: start, end_date: end, day_shift: 'keep_order' })
    const count = moved ? droppedCount(bundle, daysBetween(start, end) + 1) : 0
    if (count) return shrink.open(JSON.stringify({ tripId: trip.id, input, count } satisfies ShrinkValue))
    setBusy(true)
    const done = await save(() => updateTrip(trip.id, input))
    setBusy(false)
    if (done.ok) {
      closeSheets()
      say('저장했어요')
    }
  }

  return (
    <Sheet
      title="이름과 날짜 고치기"
      unsaved={dirty}
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" busy={busy} locked={locked}>
          저장
        </Button>
      }
    >
      <TextField label="여행 이름" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="mt-5 grid grid-cols-2 gap-2 *:mt-0 narrow:grid-cols-1">
        <TextField label="가는 날" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        <TextField label="오는 날" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <Label htmlFor="trip-currency">여행지에서 쓰는 돈</Label>
      <select id="trip-currency" className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {currencies
          .filter((c) => !c.is_archived || c.code === currency)
          .map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
      </select>
      <p className="mt-1.5 text-13 text-ink-2">지출을 적을 때 이 돈이 먼저 나와요.</p>
      {error && (
        <p role="alert" className="mt-3 text-14 font-bold text-red">
          {error}
        </p>
      )}
    </Sheet>
  )
}

interface ShrinkValue {
  tripId: number
  input: TripUpdateInput
  count: number
}

export function ShrinkSheet({ value, close }: SheetViewProps) {
  const data = parseValue<ShrinkValue>(value)
  const result = useSheetTrip(data?.tripId ?? 0)
  const { save, locked } = useSave({ readOnly: result.readOnly })
  const { say } = useNotify()
  const closeSheets = useCloseSheets()
  const [busy, setBusy] = useState(false)
  if (!data) return null

  const run = async () => {
    setBusy(true)
    const done = await save(() => updateTrip(data.tripId, data.input))
    setBusy(false)
    if (done.ok) {
      closeSheets()
      say('저장했어요')
    }
  }

  return (
    <Sheet ask title="빠지는 날에 장소가 있어요">
      <p>
        빠지는 날의 장소 {data.count}곳을 마지막 날{data.input.end_date ? `인 ${longDate(data.input.end_date)}` : ''} 맨 뒤로 옮기고 저장할까요?
      </p>
      <div className="mt-5 flex flex-col gap-2">
        <Button variant="primary" busy={busy} locked={locked} data-autofocus onClick={() => void run()}>
          옮기고 저장
        </Button>
        <Button onClick={close}>날짜 다시 고르기</Button>
      </div>
    </Sheet>
  )
}
