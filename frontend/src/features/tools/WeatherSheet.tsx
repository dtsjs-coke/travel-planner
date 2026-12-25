/** 날씨와 시차. 셈과 자료는 옛 화면과 같다(Open-Meteo, 16일 예보). */
import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, IconButton, TextButton } from '../../components/ui/Button'
import { Segmented } from '../../components/ui/Chip'
import { inputClass } from '../../components/ui/inputClass'
import { Row, Rows } from '../../components/ui/Row'
import { Sheet } from '../../components/ui/Sheet'
import { agoText, longDate, monthDay, weekday, addDays } from '../../lib/dates'
import { localDate } from '../../lib/travelCalc'
import { COUNTRIES, FALLBACK_TIMEZONES } from '../../lib/tools/countries'
import { describeWeather, fetchForecast, geocode, type GeoPlace } from '../../lib/tools/openMeteo'
import type { SheetViewProps } from '../shell/sheets'
import { useToolTrip } from './useToolTrip'

/** 예보를 받는 날 수(오늘 포함) */
const DAYS = 16

const VIEWS = [
  { value: 'weather', label: '날씨' },
  { value: 'time', label: '시차' },
] as const

const placeName = (p: GeoPlace) => [p.name, p.admin1, p.country].filter(Boolean).join(', ')

export function WeatherSheet({ value }: SheetViewProps) {
  const tool = useToolTrip(value)
  const [view, setView] = useState<'weather' | 'time'>('weather')
  return (
    <Sheet title="날씨와 시차">
      {/* 열자마자 도시 칸의 글쇠판이 올라오지 않게 처음 초점을 여기 둔다 */}
      <span tabIndex={-1} data-autofocus />
      <Segmented label="볼 것" className="mb-4" options={VIEWS} value={view} onChange={setView} />
      {view === 'weather' ? (
        <Weather guess={tool.place} start={tool.trip?.start_date ?? null} end={tool.trip?.end_date ?? tool.trip?.start_date ?? null} />
      ) : (
        <Clock guess={tool.country?.timezone ?? tool.place?.timezone ?? null} />
      )}
    </Sheet>
  )
}

/** 여행 날짜가 예보 범위를 벗어날 때의 안내 */
function rangeNote(start: string | null, end: string | null): string | null {
  if (!start || !end) return null
  const today = localDate(new Date())
  const lastDay = addDays(today, DAYS - 1)
  if (end < today) return `지난 여행이에요. 오늘부터 ${DAYS}일 예보를 보여 드려요.`
  if (start > lastDay) return `여행 날짜의 예보는 ${longDate(addDays(start, 1 - DAYS))}부터 볼 수 있어요. 지금은 오늘부터 ${DAYS}일 예보예요.`
  if (end > lastDay) return `${monthDay(addDays(lastDay, 1))}부터의 날짜는 아직 예보가 없어요. ${longDate(addDays(end, 1 - DAYS))}부터는 마지막 날까지 볼 수 있어요.`
  return null
}

function Weather({ guess, start, end }: { guess: GeoPlace | null; start: string | null; end: string | null }) {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPlace] = useState<GeoPlace | null>(null)
  const place = picked ?? guess

  const search = useQuery({ queryKey: ['tools', 'geo', query], queryFn: () => geocode(query), enabled: query.length >= 2, retry: 1 })
  const forecast = useQuery({
    queryKey: ['tools', 'wx', place?.latitude.toFixed(2), place?.longitude.toFixed(2)],
    queryFn: () => fetchForecast(place!.latitude, place!.longitude),
    enabled: place !== null,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  })
  const data = forecast.data?.data
  const note = rangeNote(start, end)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (input.trim().length >= 2) setQuery(input.trim())
  }

  return (
    <>
      <form onSubmit={submit} className="flex gap-2">
        <input className={inputClass} aria-label="도시 이름" placeholder="도시 이름" enterKeyHint="search" value={input} onChange={(e) => setInput(e.target.value)} />
        <Button type="submit" className="shrink-0" disabled={input.trim().length < 2}>
          찾기
        </Button>
      </form>
      {query && (
        <div role="status" className="mt-2">
          {search.isLoading && <p className="text-ink-2">찾고 있어요.</p>}
          {search.isError && <p className="text-ink-2">도시를 찾지 못했어요. 잠시 뒤에 다시 해 주세요.</p>}
          {search.data?.data.length === 0 && <p className="text-ink-2">"{query}"은(는) 찾지 못했어요.</p>}
          <Rows className="-mx-5">
            {search.data?.data.map((p) => (
              <Row
                key={`${p.latitude},${p.longitude}`}
                title={placeName(p)}
                onClick={() => {
                  setPlace(p)
                  setQuery('')
                }}
              />
            ))}
          </Rows>
        </div>
      )}
      {note && <p className="mt-3 rounded-ctl bg-ground px-3 py-2.5 text-14">{note}</p>}
      {!place && <p className="mt-4 text-ink-2">도시를 찾아서 고르면 {DAYS}일 예보를 보여 드려요.</p>}
      {place && (
        <>
          <h3 className="mt-4 text-18 font-bold">{placeName(place)}</h3>
          {data?.current && (
            <p>
              지금 {describeWeather(data.current.weatherCode).label}, {Math.round(data.current.temperature)}°C
            </p>
          )}
          {forecast.isLoading && <p className="mt-2 text-ink-2">예보를 불러오고 있어요.</p>}
          {forecast.isError && (
            <p className="mt-2 text-ink-2">
              날씨를 불러오지 못했어요. <TextButton onClick={() => void forecast.refetch()}>다시 불러오기</TextButton>
            </p>
          )}
          {forecast.data?.offline && <p className="text-13 text-ink-2">{agoText(localDate(new Date(forecast.data.fetchedAt)))}에 받아 둔 예보예요.</p>}
          <ul className="mt-2 divide-y divide-line">
            {data?.daily.map((d) => {
              const inTrip = start !== null && end !== null && d.date >= start && d.date <= end
              return (
                <li key={d.date} className="flex items-center gap-3 py-2.5">
                  <span className="w-18 shrink-0 text-15">
                    <b>
                      {monthDay(d.date)} {weekday(d.date)}
                    </b>
                    {inTrip && <small className="block text-13 text-ink-2">여행 날</small>}
                  </span>
                  <span className="min-w-0 flex-1">
                    {describeWeather(d.weatherCode).label}
                    {d.precipProb !== null && <small className="block text-13 text-ink-2">비 올 확률 {d.precipProb}%</small>}
                  </span>
                  <span className="shrink-0 text-right">
                    <b>{Math.round(d.max)}°</b>
                    <span className="text-ink-2"> / {Math.round(d.min)}°</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <p className="mt-3 text-13 text-ink-2">
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">
          Weather data by Open-Meteo.com
        </a>
      </p>
    </>
  )
}

const HOME = 'Asia/Seoul'

function zones(): string[] {
  try {
    const list = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone')
    return list?.length ? list : FALLBACK_TIMEZONES
  } catch {
    return FALLBACK_TIMEZONES
  }
}

/** 그 시간대의 벽시계를 UTC인 것처럼 센 값(ms) */
function wall(tz: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
}

function zoneName(tz: string): string {
  if (tz === HOME) return '서울'
  return COUNTRIES.find((c) => c.timezone === tz)?.name ?? tz.replace(/_/g, ' ')
}

function diffText(tz: string, now: Date): string {
  const there = wall(tz, now)
  const here = wall(HOME, now)
  if (there === here) return '서울과 같은 시각'
  const hours = Math.abs(there - here) / 3_600_000
  const day = Math.floor(there / 86_400_000) - Math.floor(here / 86_400_000)
  return `서울보다 ${Number.isInteger(hours) ? hours : hours.toFixed(1)}시간 ${there > here ? '빨라요' : '느려요'}${day > 0 ? ', 서울 기준 내일' : day < 0 ? ', 서울 기준 어제' : ''}`
}

function Clock({ guess }: { guess: string | null }) {
  const [now, setNow] = useState(() => new Date())
  const [added, setAdded] = useState<string[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const shown = [...new Set([HOME, ...(guess && !removed.includes(guess) ? [guess] : []), ...added])]

  return (
    <>
      <ul className="divide-y divide-line">
        {shown.map((tz) => (
          <li key={tz} className="flex items-center gap-2 py-3">
            <span className="min-w-0 flex-1">
              <b className="block">{zoneName(tz)}</b>
              <small className="block text-13 text-ink-2">
                {new Intl.DateTimeFormat('ko-KR', { timeZone: tz, month: 'long', day: 'numeric', weekday: 'short' }).format(now)}
                {tz !== HOME && `, ${diffText(tz, now)}`}
              </small>
            </span>
            <b className="shrink-0 text-28 tabular-nums">{new Intl.DateTimeFormat('ko-KR', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)}</b>
            {tz !== HOME && (
              <IconButton
                icon="close"
                label={`${zoneName(tz)} 시계 빼기`}
                className="-mr-2"
                onClick={() => {
                  setAdded((a) => a.filter((z) => z !== tz))
                  setRemoved((r) => [...r, tz])
                }}
              />
            )}
          </li>
        ))}
      </ul>
      <select
        className={`${inputClass} mt-3`}
        aria-label="시계 더하기"
        value=""
        onChange={(e) => {
          const tz = e.target.value
          setAdded((a) => [...a, tz])
          setRemoved((r) => r.filter((z) => z !== tz))
        }}
      >
        <option value="">시계 더하기</option>
        <optgroup label="자주 가는 곳">
          {COUNTRIES.filter((c) => !shown.includes(c.timezone)).map((c) => (
            <option key={c.code} value={c.timezone}>
              {c.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="모든 시간대">
          {zones()
            .filter((z) => !shown.includes(z))
            .map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
        </optgroup>
      </select>
      <p className="mt-3 text-13 text-ink-2">이 기기의 시계를 기준으로 셈해요.</p>
    </>
  )
}
