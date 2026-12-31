/** `leg`는 경로 보기, `legedit`는 이동수단과 이동 메모 수정(value "앞 장소 id-다음 장소 id", ADR-0020). */
import { useState } from 'react'
import { setLegs, type LegInput } from '../../../api/route'
import { getTripBundle } from '../../../api/trips'
import { Button, LinkButton, TextButton } from '../../../components/ui/Button'
import { cx } from '../../../components/ui/cx'
import { TextField } from '../../../components/ui/Field'
import { Icon } from '../../../components/ui/Icon'
import { AskSave, Sheet } from '../../../components/ui/Sheet'
import { CheckBox } from '../../../components/ui/Toggle'
import { useAuth } from '../../../context/AuthContext'
import { useBackLayer, useSwapLayer } from '../../../hooks/useBackLayer'
import { useEdits } from '../../../hooks/useEdits'
import { useNotify } from '../../../hooks/useNotify'
import { ro } from '../../../lib/korean'
import { lockReason } from '../../../lib/lockReason'
import { parseDate } from '../../../lib/dates'
import { directionsUrl, LEG_MODES, legInfo, legText } from '../../../lib/travelText'
import type { ItineraryItem, LegMode, TripBundle } from '../../../types/models'
import { Clash } from '../../prep/Clash'
import { GONE } from '../../prep/edits'
import type { SheetViewProps } from '../../shell/sheets'
import { useTrip, useTripSave } from '../../shell/tripContext'
import { curOf, money } from '../../spend/money'
import { dayLegs, findLeg, legExpenses, legOf, type LegChoice } from '../route'
import { DetailSheet, MemoText } from './DetailSheet'

const MOVED = '장소가 지워졌거나 순서가 바뀌었어요. 다시 골라 주세요.'

export function LegEditSheet(props: SheetViewProps) {
  return <LegSheet {...props} editing />
}

export function LegSheet({ value, close, editing = false }: SheetViewProps & { editing?: boolean }) {
  const { days } = useTrip()
  const found = findLeg(days, value)
  if (!found || !value) {
    return (
      <Sheet title="이동수단">
        <p className="text-ink-2">{MOVED}</p>
      </Sheet>
    )
  }
  if (editing) return <Editor {...found} value={value} close={close} />
  const { from, to } = found
  const { mode, memo } = legOf(from, to)
  const info = legInfo(from, to, mode)
  return (
    <DetailSheet title="경로 정보" sub={`${from.title}에서 ${to.title}까지`} editor="legedit" value={value}>
      <p className="mt-2 flex items-center gap-2 font-bold">
        <Icon name={info?.icon ?? 'route'} size={20} />
        {info ? legText(info) : '이동수단 미정'}
      </p>
      {memo && <div className="mt-3"><MemoText text={memo} /></div>}
      <LegCosts from={from} to={to} />
      {info?.travel && (
        <LinkButton className="mt-4" wide icon="nav" href={directionsUrl(to, { from, travel: info.travel })}>길찾기</LinkButton>
      )}
    </DetailSheet>
  )
}

function LegCosts({ from, to, onEdit }: { from: ItineraryItem; to: ItineraryItem; onEdit?: (id: number) => void }) {
  const { bundle } = useTrip()
  const costs = legExpenses(bundle.expenses, from, to)
  if (!costs.length) return null
  return (
    <div className="mt-3 border-t border-line pt-3">
      <h3 className="text-14 font-bold">이동 비용</h3>
      {costs.map((e) => (
        <div key={e.id} className="flex min-h-11 items-center justify-between gap-2">
          <span className="min-w-0 wrap-anywhere text-14">{e.title}</span>
          <span className="shrink-0 font-bold">{money(e.amount, curOf(bundle.currencies, e.currency))}</span>
          {onEdit && <TextButton className="shrink-0" onClick={() => onEdit(e.id)} aria-label={`${e.title} 비용 수정`}>수정</TextButton>}
        </div>
      ))}
    </div>
  )
}

const MODES: (LegMode | null)[] = [null, ...(Object.keys(LEG_MODES) as LegMode[])]
const modeName = (mode: LegMode | null) => (mode ? LEG_MODES[mode].label : '알아서')

function Editor({ day, from, to, value, close }: { day: TripBundle['days'][number]; from: ItineraryItem; to: ItineraryItem; value: string; close: () => void }) {
  const { bundle } = useTrip()
  const { save, blocked, locked } = useTripSave()
  const { online, canEdit } = useAuth()
  const { say, show } = useNotify()
  const swap = useSwapLayer()
  const spend = useBackLayer('spend')
  const link = useBackLayer('linkexpense')
  const [all, setAll] = useState(false)
  const [next, setNext] = useState<(() => void) | null>(null)
  const pair = { from_item_id: from.id, to_item_id: to.id }
  const legs = dayLegs(day.items)

  /** 하루를 한 번에 바꿀 때 함께 바뀌는 다른 길 */
  const others = (mode: LegMode | null): { change: LegInput; undo: LegInput }[] =>
    legs
      .filter((l) => l.to.id !== to.id && legOf(l.from, l.to).mode !== mode)
      .map((l) => {
        const ids = { from_item_id: l.from.id, to_item_id: l.to.id }
        return { change: { ...ids, mode }, undo: { ...ids, mode: legOf(l.from, l.to).mode } }
      })
  const { form, set, unsaved, busy, clash, submit, settle, reset } = useEdits<LegChoice>({
    initial: legOf(from, to),
    clean: (f) => ({ ...f, memo: f.memo.trim() }),
    read: async () => {
      const latest = findLeg((await getTripBundle(bundle.trip.id)).days, value)
      return latest && legOf(latest.from, latest.to)
    },
    send: (patch): Promise<unknown> => setLegs(day.id, [{ ...pair, ...patch }, ...rest.map((o) => o.change)]),
    save,
  })
  const rest: ReturnType<typeof others> = all ? others(form.mode) : []
  const dirty = unsaved || rest.length > 0
  const [saving, setSaving] = useState(false)
  const waiting = busy || saving

  /** 저장했으면 되돌릴 때 보낼 것(바꾼 것이 없으면 빈 목록), 아니면 null */
  const store = async (base?: LegChoice): Promise<LegInput[] | null> => {
    if (waiting || blocked()) return null
    const undoRest = rest.map((o) => o.undo)
    const before = await submit(base)
    if (before === GONE) {
      say(MOVED)
      return null
    }
    if (!before) return null
    if (Object.keys(before).length) return [{ ...pair, ...before }, ...undoRest]
    if (!rest.length) return []
    // 이 길은 그대로이고 다른 길만 바뀐다.
    setSaving(true)
    const done = await save(() => setLegs(day.id, rest.map((o) => o.change)))
    setSaving(false)
    return done.ok ? undoRest : null
  }
  const saveAndClose = async (base?: LegChoice) => {
    const undo = await store(base)
    if (!undo) return
    close()
    if (undo.length) show({ text: undo.length > 1 ? `이동 ${undo.length}곳을 바꿨어요` : '이동수단을 저장했어요', undo: async () => (await save(() => setLegs(day.id, undo))).ok })
  }
  const addCost = async () => {
    if (waiting || blocked()) return
    if (dirty && !(await store())) return
    setAll(false)
    spend.open(`leg:${value}`)
  }
  const toMemo = () => {
    if (blocked()) return
    const go = () => swap('memoedit', `after:${from.id}`)
    if (dirty) setNext(() => go)
    else go()
  }

  const auto = legInfo(from, to)
  const travel = legInfo(from, to, form.mode)?.travel
  const date = parseDate(day.date)
  return (
    <Sheet
      title="이동수단"
      sub={<span className="block break-words">{from.title}에서 {to.title}까지</span>}
      unsaved={dirty}
      onSubmit={() => void saveAndClose()}
      footer={
        <>
          {travel && <LinkButton icon="nav" href={directionsUrl(to, { from, travel })}>길찾기</LinkButton>}
          <Button type="submit" variant="primary" locked={locked} busy={waiting}>{waiting ? '저장하는 중' : '저장'}</Button>
        </>
      }
    >
      {locked && <p className="mb-3 text-13 text-ink-2">{lockReason(online, canEdit)}</p>}
      <div role="radiogroup" aria-label="이동수단 고르기" className="grid grid-cols-4 gap-2 narrow:grid-cols-2">
        {MODES.map((mode) => (
          <label
            key={mode ?? 'auto'}
            className={cx(
              'relative flex min-h-18 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-ctl border-[1.5px] px-0.5 py-1.5 text-center text-13 leading-tight has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink',
              form.mode === mode ? 'border-ink bg-ink font-bold text-white' : 'border-field bg-paper',
            )}
          >
            <input type="radio" name="leg-mode" className="absolute size-px opacity-0" disabled={locked} data-autofocus={form.mode === mode || undefined} checked={form.mode === mode} onChange={() => set({ mode })} />
            <Icon name={mode ? LEG_MODES[mode].icon : (auto?.icon ?? 'route')} />
            <span>{modeName(mode)}</span>
            {!mode && <span className="font-normal">{!auto ? '위치 없음' : auto.shape === 'walk' ? '걷기' : '대중교통'}</span>}
          </label>
        ))}
      </div>
      {form.mode && !travel && <p className="mt-2 text-13 text-ink-2">비행기와 배는 표시만 해요. 길찾기는 열리지 않아요.</p>}
      {legs.length > 1 && !locked && (
        <button type="button" role="checkbox" aria-checked={all} onClick={() => setAll(!all)} className="mt-3 flex min-h-12 w-full items-center gap-3 text-left">
          <CheckBox checked={all} />
          <span className="min-w-0">
            {date.getMonth() + 1}월 {date.getDate()}일 이동을 모두 이걸로
            {all && <span className="block text-13 text-ink-2">이날 이동 {legs.length}곳이 모두 {form.mode ? `"${modeName(form.mode)}"${ro(modeName(form.mode))}` : '앱이 정하는 대로'} 바뀌어요</span>}
          </span>
        </button>
      )}
      <div className="mt-4">
        <TextField label="이동 메모" maxLength={200} placeholder="예: 공항 급행, 9시 5분 출발" readOnly={locked} value={form.memo} onChange={(e) => set({ memo: e.target.value })} />
      </div>
      <LegCosts from={from} to={to} onEdit={locked || waiting ? undefined : (id) => !blocked() && spend.open(String(id))} />
      {!bundle.expenses_hidden && <div className="mt-3">
        <Button wide icon="plus" locked={locked} disabled={waiting} onClick={() => void addCost()}>
          {dirty ? '경로 저장 후 이동 비용 추가' : '이동 비용 추가'}
        </Button>
        <TextButton icon="link" locked={locked} disabled={waiting} onClick={() => !blocked() && link.open(`leg:${value}`)}>기존 지출 연결</TextButton>
        <p className="text-13 text-ink-2">비용은 선택 사항이에요. 이 구간에만 등록되고 지출과 정산에 반영돼요.</p>
      </div>}
      {clash && (
        <Clash
          name={`${from.title}에서 ${to.title}까지`}
          rows={clash.keys.map((k) => (k === 'mode' ? { label: '이동수단', value: modeName(clash.theirs.mode) } : { label: '메모', value: clash.theirs.memo }))}
          onMine={() => void saveAndClose(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      <div className="mt-4 flex min-h-14 items-center border-t border-line">
        <TextButton icon="note" locked={locked} onClick={toMemo}>이 사이에 메모 넣기</TextButton>
      </div>
      {next && (
        <AskSave
          onSave={() => {
            setNext(null)
            void store().then((done) => done && next())
          }}
          onDiscard={() => {
            setNext(null)
            reset()
            setAll(false)
            next()
          }}
          onStay={() => setNext(null)}
        />
      )}
    </Sheet>
  )
}
