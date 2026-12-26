/** `note` 시트: 정보 올리기와 고치기(명세 7.4). 값은 글 id 또는 없음. */
import { useRef, useState } from 'react'
import { createNote, updateNote, type TripNoteInput } from '../../api/notes'
import { getTripBundle } from '../../api/trips'
import { Button, TextButton } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { Label, TextAreaField, TextField } from '../../components/ui/Field'
import { Icon } from '../../components/ui/Icon'
import { Sheet } from '../../components/ui/Sheet'
import { useNotify } from '../../hooks/useNotify'
import type { TripNote } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'
import { Clash } from './Clash'
import { changedKeys, clashKeys, GONE, orGone, pick } from './edits'
import { NOTE_KINDS } from './kinds'

export function NoteSheet({ value, close }: SheetViewProps) {
  const trip = useTripOptional()
  const id = value ? Number(value) : null
  // 처음 한 번만 찾는다. 지운 뒤 묶음이 바뀌어도 시트가 갈아 끼워지지 않게 한다.
  const [original] = useState(() => trip?.bundle.notes.find((n) => n.id === id) ?? null)
  if (!trip || (id !== null && !original)) {
    return (
      <Sheet title="정보 고치기">
        <p className="text-ink-2">지워졌거나 찾을 수 없는 글이에요.</p>
      </Sheet>
    )
  }
  return <Form original={original} close={close} />
}

const formOf = (note: TripNote | null) => ({
  kind: note?.kind ?? ('other' as const),
  title: note?.title ?? '',
  body: note?.body ?? '',
  url: note?.url ?? '',
  pin: note?.is_pinned ?? false,
  date: note?.booking_date ?? '',
  time: note?.booking_time?.slice(0, 5) ?? '',
  code: note?.booking_code ?? '',
})
type Fields = ReturnType<typeof formOf>

function inputOf(form: Fields) {
  const url = form.url.trim()
  return {
    kind: form.kind,
    title: form.title.trim(),
    body: form.body.trim() || null,
    url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null,
    is_pinned: form.pin,
    booking_date: form.date || null,
    booking_time: form.time || null,
    booking_code: form.code.trim() || null,
  } satisfies TripNoteInput
}
type Input = ReturnType<typeof inputOf>

/** 보내는 칸 → 화면의 칸과 이름 */
const FIELD: Record<keyof Input, [keyof Fields, string]> = {
  kind: ['kind', '종류'],
  title: ['title', '제목'],
  body: ['body', '내용'],
  url: ['url', '링크'],
  is_pinned: ['pin', '고정'],
  booking_date: ['date', '날짜'],
  booking_time: ['time', '시각'],
  booking_code: ['code', '예약번호'],
}

const shownValue = (key: keyof Input, value: Input[keyof Input]) =>
  key === 'kind' ? (NOTE_KINDS.find((k) => k.kind === value)?.name ?? '') : typeof value === 'boolean' ? (value ? '함' : '안 함') : (value ?? '')

function Form({ original, close }: { original: TripNote | null; close: () => void }) {
  const { bundle, me } = useTripOptional()!
  const { blocked, save, locked } = useTripSave()
  const { say, remove } = useNotify()
  const [start, setStart] = useState(() => formOf(original))
  const [form, setForm] = useState(start)
  const set = (patch: Partial<Fields>) => setForm((f) => ({ ...f, ...patch }))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [gone, setGone] = useState(false)
  const [clash, setClash] = useState<{ keys: (keyof Input)[]; note: TripNote } | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const sending = useRef(false)

  /** `base`는 내가 보고 고치기 시작한 값. "내 내용으로 저장"은 바뀐 칸의 기준을 새 값으로 옮겨서 부른다. */
  const submit = async (base = start) => {
    if (sending.current || blocked()) return
    if (!form.title.trim()) {
      setError('제목을 적어 주세요.')
      titleRef.current?.focus()
      return
    }
    const mine = inputOf(form)
    const editing = gone ? null : original
    const keys = editing ? changedKeys(inputOf(base), mine) : []
    if (editing && !keys.length) return close()
    sending.current = true
    setBusy(true)
    const done = await save(async () => {
      if (!editing) return createNote(bundle.trip.id, { ...mine, author_id: me.personId })
      const latest = (await getTripBundle(bundle.trip.id)).notes.find((n) => n.id === editing.id)
      if (!latest) return GONE
      const clashed = clashKeys(inputOf(base), mine, inputOf(formOf(latest)))
      if (clashed.length) return { clashed, latest }
      return orGone(updateNote(editing.id, pick(mine, keys)))
    })
    sending.current = false
    setBusy(false)
    if (!done.ok) return
    setClash(null)
    if (done.value === GONE) return setGone(true)
    if ('clashed' in done.value) return setClash({ keys: done.value.clashed, note: done.value.latest })
    close()
    say(editing ? '고쳤어요' : '올렸어요')
  }

  /** 바뀐 칸의 기준을 최신 값으로. `take`면 내 칸도 최신 값으로 바꾼다. */
  const settle = (take: boolean) => {
    const theirs = formOf(clash!.note)
    const fields = pick(theirs, clash!.keys.map((k) => FIELD[k][0]))
    const base = { ...start, ...fields }
    setStart(base)
    setClash(null)
    if (take) set(fields)
    return base
  }

  const erase = async () => {
    if (!original || blocked()) return
    if (await remove('note', original.id, original.title)) close()
  }

  const booking = form.kind === 'booking'
  return (
    <Sheet
      title={original && !gone ? '정보 고치기' : '정보 올리기'}
      unsaved={gone || JSON.stringify(form) !== JSON.stringify(start)}
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" variant="primary" locked={locked} busy={busy}>
          {busy ? '저장하는 중' : gone ? '새 글로 올리기' : original ? '저장' : '올리기'}
        </Button>
      }
    >
      {gone && (
        <p role="alert" className="mb-3 rounded-ctl border-[1.5px] border-ink p-3 font-bold">
          지워진 글이에요. 적은 내용은 새 글로 올릴 수 있어요.
        </p>
      )}
      <ChipRow label="종류">
        {NOTE_KINDS.map((k) => (
          <Chip key={k.kind} pressed={form.kind === k.kind} onClick={() => set({ kind: k.kind })}>
            <Icon name={k.icon} size={20} />
            {k.name}
          </Chip>
        ))}
      </ChipRow>
      <div className="mt-5">
        <TextField
          ref={titleRef}
          label="제목"
          maxLength={100}
          autoComplete="off"
          placeholder={booking ? '예: 난바 숙소' : form.kind === 'food' ? '예: 여기 라멘 어때?' : '예: 이거 봤어?'}
          value={form.title}
          error={error}
          onChange={(e) => {
            setError(null)
            set({ title: e.target.value })
          }}
        />
      </div>
      {booking && (
        <>
          <div className="mt-5 grid grid-cols-2 gap-2 narrow:grid-cols-1 *:mt-0!">
            <TextField label="날짜" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
            <TextField label="시각" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
          </div>
          <div className="mt-5">
            <TextField label="예약번호" maxLength={60} autoComplete="off" value={form.code} hint="여권번호나 카드번호는 적지 마세요." onChange={(e) => set({ code: e.target.value })} />
          </div>
        </>
      )}
      <div className="mt-5">
        <TextAreaField label="내용" rows={3} maxLength={5000} placeholder="적지 않아도 돼요" value={form.body} onChange={(e) => set({ body: e.target.value })} />
      </div>
      <div className="mt-5">
        <TextField label="링크" inputMode="url" maxLength={2000} autoComplete="off" placeholder="주소 붙여넣기" value={form.url} onChange={(e) => set({ url: e.target.value })} />
      </div>
      <Label>고정</Label>
      <Chip kind="toggle" pressed={form.pin} onClick={() => set({ pin: !form.pin })}>
        <Icon name="pin" size={20} />맨 위에 고정
      </Chip>
      {clash && (
        <Clash
          name={clash.note.title}
          rows={clash.keys.map((k) => ({ label: FIELD[k][1], value: String(shownValue(k, inputOf(formOf(clash.note))[k])) }))}
          onMine={() => void submit(settle(false))}
          onTheirs={() => void settle(true)}
        />
      )}
      {original && !gone && (
        <div className="mt-3 border-t border-line pt-2">
          <TextButton danger icon="trash" locked={locked} onClick={() => void erase()}>
            지우기
          </TextButton>
        </div>
      )}
    </Sheet>
  )
}
