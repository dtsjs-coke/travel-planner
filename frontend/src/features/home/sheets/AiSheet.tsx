/** `ai`: value는 JSON `{dest, start, end}`. 보내는 값은 옛 AI 추천 창과 같다. */
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import type { Theme } from '../../../api/aiSuggestion'
import { toApiError } from '../../../api/client'
import { Button, TextButton } from '../../../components/ui/Button'
import { Chip, ChipRow } from '../../../components/ui/Chip'
import { TextAreaField, TextField } from '../../../components/ui/Field'
import { Sheet } from '../../../components/ui/Sheet'
import { Loading } from '../../../components/ui/Status'
import { useLeaveTo } from '../../../hooks/useLeaveTo'
import { useNotify } from '../../../hooks/useNotify'
import { tripListKey } from '../../../hooks/useTripBundle'
import { monthDay, nightsText, weekday } from '../../../lib/dates'
import { messageForError } from '../../../lib/errorMessages'
import { daysBetween } from '../../../lib/travelCalc'
import { paths } from '../../shell/paths'
import type { SheetViewProps } from '../../shell/sheets'
import { keepDraft, readDraft, startSuggestion, useAiBusy, type AiDraft } from '../aiJob'
import { useAppSave, parseValue } from './common'

const COUNTRY: Record<string, string> = {
  오사카: '일본', 교토: '일본', 도쿄: '일본', 후쿠오카: '일본', 제주: '한국', 부산: '한국',
  타이베이: '대만', 방콕: '태국', 다낭: '베트남', 파리: '프랑스',
}
const THEMES = [['food', '맛집'], ['heritage', '유적지'], ['landmark', '명소'], ['cafe', '카페']] as const
const PACES = [['relaxed', '느긋하게'], ['normal', '적당히'], ['packed', '부지런히']] as const
const SCOPES = [['selected_only', '이 도시만'], ['include_nearby', '가까운 도시까지']] as const

const splitCities = (text: string) => [...new Set(text.split(/[,、]/).map((c) => c.trim()).filter(Boolean))]

export function AiSheet({ value }: SheetViewProps) {
  const data = parseValue<{ dest: string; start: string; end: string }>(value) ?? { dest: '', start: '', end: '' }
  const [draft, setDraft] = useState<AiDraft>(
    () =>
      readDraft(data.dest) ?? {
        dest: data.dest, country: COUNTRY[data.dest] ?? '', cities: data.dest, country2: '', cities2: '',
        more: false, themes: [], pace: 'normal', scope: 'selected_only', note: '', count: 1,
      },
  )
  const [error, setError] = useState('')
  const busy = useAiBusy()
  const { blocked, locked } = useAppSave()
  const { show } = useNotify()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const leaveTo = useLeaveTo()
  // 다 됐을 때 이 시트가 아직 떠 있으면 바로 열고, 아니면 알림만 띄운다.
  const here = useRef<typeof leaveTo | null>(null)
  useEffect(() => {
    here.current = leaveTo
    return () => {
      here.current = null
    }
  })

  const set = (patch: Partial<AiDraft>) =>
    setDraft((d) => {
      const next = { ...d, ...patch }
      keepDraft(next)
      return next
    })

  const submit = () => {
    if (busy || blocked()) return
    const regions = [
      { country: draft.country.trim(), cities: splitCities(draft.cities) },
      ...(draft.more ? [{ country: draft.country2.trim(), cities: splitCities(draft.cities2) }] : []),
    ].filter((r) => r.country || r.cities.length)
    if (!regions.length || regions.some((r) => !r.country || !r.cities.length)) return setError('나라와 도시를 함께 적어 주세요.')
    if (regions.reduce((n, r) => n + r.cities.length, 0) > 3) return setError('도시는 모두 3곳까지 적을 수 있어요.')
    setError('')
    const job = startSuggestion({
      regions,
      start_date: data.start,
      end_date: data.end,
      area_scope: draft.scope,
      pace: draft.pace,
      themes: draft.themes,
      extra_notes: draft.note.trim() || undefined,
      plan_count: draft.count,
    })
    job?.then(
      async (result) => {
        await queryClient.invalidateQueries({ queryKey: tripListKey })
        const made = result.created_trips
        if (!made.length) {
          show({ text: '초안을 만들지 못했어요. 조건을 바꿔 다시 해 주세요.' })
          return
        }
        const to = made.length === 1 ? paths.trip(made[0].id) : paths.list
        const text =
          (made.length === 1 ? '초안을 만들었어요. 안 갈 곳은 지우면 돼요' : `초안 ${made.length}가지를 만들었어요. 비교해 보고 고르세요`) +
          (result.failed_plan_count ? `. ${result.failed_plan_count}가지는 만들지 못했어요` : '')
        if (here.current) {
          here.current(to, { state: { fromList: true }, then: () => show({ text }) })
        } else {
          show({ text, action: { label: '보기', onClick: () => void navigate(to, { state: { fromList: true } }) } })
        }
      },
      (err) => {
        const message = messageForError(toApiError(err), '초안을 만들지 못했어요. 잠시 뒤에 다시 해 주세요.')
        if (here.current) setError(message)
        else show({ text: message })
      },
    )
  }

  if (busy) {
    return (
      <Sheet title="초안을 만들고 있어요">
        <Loading text="1분쯤 걸려요. 닫아도 계속 만들고, 다 되면 알려 드려요." />
      </Sheet>
    )
  }

  const pick = <T extends string>(label: string, options: readonly (readonly [T, string])[], on: (v: T) => boolean, choose: (v: T) => void, kind: 'one' | 'toggle' = 'one') => (
    <>
      <p className="mt-5 mb-2 text-14 font-bold">{label}</p>
      <ChipRow label={label}>
        {options.map(([v, name]) => (
          <Chip key={v} kind={kind} pressed={on(v)} onClick={() => choose(v)}>
            {name}
          </Chip>
        ))}
      </ChipRow>
    </>
  )

  return (
    <Sheet
      title="어떤 여행이 좋아요?"
      sub={`${monthDay(data.start)} ${weekday(data.start)} ~ ${monthDay(data.end)} ${weekday(data.end)}, ${nightsText(daysBetween(data.start, data.end) + 1)}`}
      onSubmit={submit}
      footer={
        <Button type="submit" variant="primary" locked={locked}>
          초안 받기
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-2 *:mt-0">
        <TextField label="나라" maxLength={50} value={draft.country} onChange={(e) => set({ country: e.target.value })} />
        <TextField label="도시" maxLength={150} value={draft.cities} onChange={(e) => set({ cities: e.target.value })} />
      </div>
      {draft.more && (
        <div className="mt-5 grid grid-cols-2 gap-2 *:mt-0">
          <TextField label="두 번째 나라" maxLength={50} value={draft.country2} onChange={(e) => set({ country2: e.target.value })} />
          <TextField label="도시" maxLength={150} value={draft.cities2} onChange={(e) => set({ cities2: e.target.value })} />
        </div>
      )}
      <p className="mt-1.5 text-13 text-ink-2">도시는 쉼표로 나눠 모두 3곳까지 적을 수 있어요.</p>
      {!draft.more && (
        <TextButton icon="plus" onClick={() => set({ more: true })}>
          나라 하나 더
        </TextButton>
      )}
      {pick<Theme>('무엇을 좋아해요?', THEMES, (v) => draft.themes.includes(v), (v) => set({ themes: draft.themes.includes(v) ? draft.themes.filter((t) => t !== v) : [...draft.themes, v] }), 'toggle')}
      {pick('얼마나 다닐까요?', PACES, (v) => draft.pace === v, (pace) => set({ pace }))}
      {pick('어디까지 볼까요?', SCOPES, (v) => draft.scope === v, (scope) => set({ scope }))}
      <div className="mt-5">
        <TextAreaField label="더 바라는 점" rows={2} maxLength={200} placeholder="예: 많이 걷지 않게 해 주세요" value={draft.note} onChange={(e) => set({ note: e.target.value })} />
      </div>
      {pick('몇 가지를 받아 볼까요?', [['1', '1가지'], ['2', '2가지'], ['3', '3가지']] as const, (v) => String(draft.count) === v, (v) => set({ count: Number(v) }))}
      <p className="mt-2 text-13 text-ink-2">한 가지마다 여행이 하나씩 생겨요. 비교해 보고 필요 없는 것은 지우면 돼요.</p>
      {error && (
        <p role="alert" className="mt-3 text-14 font-bold text-red">
          {error}
        </p>
      )}
    </Sheet>
  )
}
