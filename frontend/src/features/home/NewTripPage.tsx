/** 새 여행(6.3). 한 화면에 질문 하나, 층 `step2`·`step3`. `?copy=<id>`로 오면 "지난 여행 복사"가 골라져 있다. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { copyTrip, createTrip } from '../../api/trips'
import { Button, IconButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Label, TextField } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useLeaveTo } from '../../hooks/useLeaveTo'
import { useNotify } from '../../hooks/useNotify'
import { useSave } from '../../hooks/useSave'
import { useTripList } from '../../hooks/useTripBundle'
import { addDays, monthDay, nightsText, weekday } from '../../lib/dates'
import { josa } from '../../lib/korean'
import { daysBetween } from '../../lib/travelCalc'
import type { TripDetail, TripListItem } from '../../types/models'
import { CopyBanner } from '../shell/CopyGate'
import { pushTripLayers, type TripEntryState } from '../shell/openTrip'
import { paths } from '../shell/paths'
import { SheetHost } from '../shell/SheetHost'
import { useAiBusy } from './aiJob'
import { dateProblem } from './dateProblem'
import { useCurrencies } from './queries'

/** 빠른 칩과 그곳에서 쓰는 돈 */
const DESTINATIONS: Record<string, string> = {
  오사카: 'JPY', 교토: 'JPY', 도쿄: 'JPY', 후쿠오카: 'JPY', 제주: 'KRW', 부산: 'KRW', 타이베이: 'TWD', 방콕: 'THB',
}
const AI_MAX_DAYS = 14
/** 무료 Gemini가 자주 답하지 않아 막아 둠(2026-12-26). 다시 열 때는 true로 바꾼다. */
const AI_OPEN: boolean = false
type Way = 'find' | 'empty' | 'copy' | 'ai'

const tripLength = (t: TripListItem) => (t.start_date && t.end_date ? daysBetween(t.start_date, t.end_date) + 1 : 0)
const dayText = (date: string) => `${monthDay(date)} ${weekday(date)}`

function uniqueName(base: string, trips: TripListItem[]) {
  let name = base
  for (let i = 2; trips.some((t) => t.name === name); i += 1) name = `${base} ${i}`
  return name
}

export default function NewTripPage() {
  const list = useTripList()
  const trips = list.data ?? []
  const copyFrom = Number(useSearchParams()[0].get('copy')) || null
  const source = trips.find((t) => t.id === copyFrom)

  const [destInput, setDest] = useState<string | null>(null)
  const dest = destInput ?? source?.destination ?? ''
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [picked, setWay] = useState<Way>(copyFrom ? 'copy' : 'find')
  const [srcId, setSrcId] = useState<number | null>(copyFrom)
  const [typedName, setName] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const two = useBackLayer('step2')
  const three = useBackLayer('step3')
  const ai = useBackLayer('ai')
  const aiBusy = useAiBusy()
  const { save, blocked, locked } = useSave({ readOnly: list.readOnly })
  const { say } = useNotify()
  const currencies = useCurrencies().data
  const navigate = useNavigate()
  const leaveTo = useLeaveTo()

  // 새로 고침으로 적은 값이 사라졌으면 앞 질문부터 다시 묻는다.
  const step = !dest.trim() ? 1 : three.isOpen && !dateProblem(start, end) ? 3 : two.isOpen ? 2 : 1
  const days = dateProblem(start, end) ? 0 : daysBetween(start, end) + 1
  const way: Way = picked === 'ai' && (!AI_OPEN || days > AI_MAX_DAYS) ? 'find' : picked
  const src = trips.find((t) => t.id === srcId) ?? trips[0]
  const autoName = uniqueName(`${dest.trim()} 여행`, trips)
  const name = typedName ?? autoName

  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [step])

  const back = () => {
    setError('')
    if ((window.history.state?.idx ?? 0) > 0) void navigate(-1)
    else void navigate(paths.list, { replace: true })
  }

  const next = (e: FormEvent) => {
    e.preventDefault()
    if (step === 1) {
      if (!dest.trim()) return setError('어디로 가는지 적거나 골라 주세요.')
      setError('')
      two.open()
    } else if (step === 2) {
      const problem = dateProblem(start, end)
      if (problem) return setError(problem)
      setError('')
      three.open()
    } else void create()
  }

  const create = async () => {
    if (blocked()) return
    if (way === 'ai') {
      if (aiBusy) return setError('지금 초안을 만들고 있어요. 다 되면 알려 드려요.')
      return ai.open(JSON.stringify({ dest: dest.trim(), start, end }))
    }
    if (!name.trim()) return setError('여행 이름을 적어 주세요.')
    if (way === 'copy' && !src) return setError('복사할 여행이 없어요.')
    setError('')
    setBusy(true)
    const local = DESTINATIONS[dest.trim()]
    const done = await save<TripDetail>(() =>
      way === 'copy'
        ? copyTrip(src.id, { name: name.trim(), start_date: tripLength(src) ? start : null })
        : createTrip({
            name: name.trim(),
            destination: dest.trim(),
            start_date: start,
            end_date: end,
            // 서버에 없는 돈이면 보내지 않는다(여행 고치기에서 고를 수 있다).
            local_currency: currencies?.some((c) => c.code === local) ? local : undefined,
          }),
    )
    setBusy(false)
    if (!done.ok) return
    const id = done.value.id
    const state: TripEntryState = { fromList: true, autoFind: way === 'find' ? dest.trim() : undefined }
    leaveTo(paths.trip(id), {
      state,
      then: () => {
        if (way === 'find') pushTripLayers(navigate, id, state, { tab: 'find' })
        say(way === 'copy' ? '지난 여행을 복사했어요' : '여행을 만들었어요')
      },
    })
  }

  const shownError = error && (
    <p role="alert" className="mt-3 text-14 font-bold text-red">
      {error}
    </p>
  )

  const ways: [Way, string, string][] = [
    ['find', '주변 명소부터 둘러보기', `${dest.trim()}의 유적지, 시장, 공원을 지도에서 찾아요`],
    ['empty', '빈 일정으로 시작', '날짜만 만들어 두고 천천히 채워요'],
    ['copy', '지난 여행 복사', '장소, 준비물, 정보를 가져와요. 지출과 예약은 빼요'],
    ['ai', 'AI에게 초안 받기', !AI_OPEN ? '준비 중이에요' : aiBusy ? '지금 만들고 있어요' : days > AI_MAX_DAYS ? `${AI_MAX_DAYS}일까지의 여행만 받을 수 있어요` : '가고 싶은 곳을 추천받아 채워요'],
  ]

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center gap-1 py-1.5 pr-2 pl-1.5">
        <IconButton icon="back" label={step > 1 ? '앞 질문으로' : '여행 목록으로'} onClick={back} />
        <h1 className="text-18 font-bold">새 여행</h1>
      </header>
      <CopyBanner result={list} />
      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="mx-auto max-w-140 px-5 pt-2 pb-8 md:pt-6">
          <ol aria-label={`3단계 중 ${step}단계`} className="mt-1 mb-7 flex items-center">
            {[1, 2, 3].map((i) => (
              <li key={i} aria-hidden="true" className={cx('flex items-center', i < 3 && 'flex-1')}>
                <i
                  className={cx(
                    'grid size-8 shrink-0 place-items-center rounded-full border-4 text-14 font-bold not-italic',
                    i <= step ? 'border-ink' : 'border-field',
                    i < step ? 'bg-ink text-white' : 'bg-paper',
                  )}
                >
                  {i}
                </i>
                {i < 3 && <i className={cx('-mx-px h-2 flex-1', i < step ? 'bg-ink' : 'bg-field/50')} />}
              </li>
            ))}
          </ol>
          <h2 ref={heading} tabIndex={-1} className="mb-4 text-[28px] leading-tight font-bold outline-none!">
            {step === 1 ? '어디로 가나요?' : step === 2 ? '언제 가나요?' : '어떻게 시작할까요?'}
          </h2>
          <form noValidate onSubmit={next}>
            {step === 1 && (
              <>
                <input
                  aria-label="여행지"
                  className={inputClass}
                  maxLength={40}
                  placeholder="도시 이름"
                  autoComplete="off"
                  value={dest}
                  onChange={(e) => setDest(e.target.value)}
                />
                <div className="mt-3">
                  <ChipRow label="자주 가는 곳">
                    {Object.keys(DESTINATIONS).map((d) => (
                      <Chip
                        key={d}
                        pressed={dest === d}
                        onClick={() => {
                          setDest(d)
                          setError('')
                        }}
                      >
                        {d}
                      </Chip>
                    ))}
                  </ChipRow>
                </div>
                {shownError}
              </>
            )}
            {step === 2 && (
              <>
                <div className="grid grid-cols-2 gap-2 *:mt-0 narrow:grid-cols-1">
                  <TextField label="가는 날" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
                  <TextField label="오는 날" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
                </div>
                <p aria-live="polite" className="mt-3 min-h-8 text-22 font-bold">
                  {days ? nightsText(days) : ''}
                </p>
                {shownError ||
                  (start && end && dateProblem(start, end) && (
                    <p role="alert" className="text-14 font-bold text-red">
                      {dateProblem(start, end)}
                    </p>
                  ))}
              </>
            )}
            {step === 3 && (
              <>
                <div role="radiogroup" aria-label="시작하는 방법">
                  {ways.map(([value, title, sub]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={way === value}
                      disabled={value === 'ai' && (!AI_OPEN || days > AI_MAX_DAYS || aiBusy)}
                      onClick={() => {
                        setWay(value)
                        setError('')
                      }}
                      className="group mb-2 flex min-h-16 w-full items-center gap-3 rounded-ctl border-[1.5px] border-field px-3.5 py-3 text-left aria-checked:border-ink aria-checked:shadow-[inset_0_0_0_1.5px_var(--color-ink)] disabled:border-line disabled:bg-ground disabled:text-ink-2"
                    >
                      <i aria-hidden="true" className="size-6 shrink-0 rounded-full border-2 border-ink-2 group-aria-checked:border-8 group-aria-checked:border-ink group-disabled:border-field" />
                      <span className="min-w-0 flex-1">
                        <b className="block">{title}</b>
                        <small className="block text-13 text-ink-2">{sub}</small>
                      </span>
                    </button>
                  ))}
                </div>
                {way === 'copy' && src && (
                  <div className="mt-5">
                    <Label htmlFor="copy-source" className="mt-0">어느 여행을 복사할까요?</Label>
                    <select id="copy-source" className={inputClass} value={src.id} onChange={(e) => setSrcId(Number(e.target.value))}>
                      {trips.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {tripLength(t) ? ` (${nightsText(tripLength(t))})` : ''}
                        </option>
                      ))}
                    </select>
                    {tripLength(src) > 0 && tripLength(src) !== days && (
                      <p className="mt-1.5 text-13 text-ink-2">
                        복사하면 원래 여행처럼 {nightsText(tripLength(src))}
                        {josa(nightsText(tripLength(src)), '이', '가')} 돼요. {dayText(start)} ~ {dayText(addDays(start, tripLength(src) - 1))}. 날짜는 나중에 고칠 수 있어요.
                      </p>
                    )}
                  </div>
                )}
                {way !== 'ai' && (
                  <div className="mt-5">
                    <TextField label="여행 이름" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                )}
                {shownError}
              </>
            )}
            <Button type="submit" variant="primary" wide className="mt-6" busy={busy} locked={step === 3 && locked}>
              {step < 3 || way === 'ai' ? '다음' : busy ? '만드는 중' : '여행 만들기'}
            </Button>
          </form>
        </div>
      </main>
      <SheetHost />
    </div>
  )
}
