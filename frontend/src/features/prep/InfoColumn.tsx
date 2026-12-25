/** 정보 모음(명세 6.8): 안 본 글, 여행 팁, 고정, 나머지 최신순. */
import { useEffect, useState } from 'react'
import { createReply } from '../../api/notes'
import { Button, IconButton, TextButton } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { inputClass } from '../../components/ui/inputClass'
import { Empty, Gap } from '../../components/ui/Row'
import { PersonTag } from '../../components/ui/Tags'
import { Ticket } from '../../components/ui/Ticket'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { agoText, monthDay, weekday } from '../../lib/dates'
import { localDate } from '../../lib/travelCalc'
import type { NoteKind, TripNote } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { NOTE_KINDS } from './kinds'
import { GONE, orGone } from './edits'
import type { Fresh } from './unseen'

const QUICK = ['좋아', '내가 할게', '나중에 얘기하자']

/** 사용자가 넣은 주소는 http(s)만 링크로 만든다. */
function linkText(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const map = (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname.startsWith('/maps')) || u.hostname === 'maps.app.goo.gl'
    return map ? '구글 지도에서 열기' : u.hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

export function InfoColumn({ fresh }: { fresh: Fresh }) {
  const { bundle } = useTrip()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const tips = useBackLayer('tips')
  const [picked, setFilter] = useTripState<NoteKind | 'all'>('prep.kind', 'all')
  const [replyTo, setReplyTo] = useState<number | null>(null)

  // 일정의 예약 줄에서 오면 그 글까지 내려가 잠깐 표시한다(명세 6.5).
  const [focus, setFocus] = useTripState<number | null>('prep.focus', null)
  useEffect(() => {
    if (focus === null) return
    const card = document.getElementById(`note-${focus}`)
    if (card) {
      card.scrollIntoView({ block: 'start' })
      card.focus({ preventScroll: true })
      card.animate?.([{ backgroundColor: '#fff1bd' }, { backgroundColor: '#fff1bd', offset: 0.7 }, { backgroundColor: 'transparent' }], 2400)
    }
    setFocus(undefined)
  }, [focus, setFocus])

  const notes = bundle.notes
  const used = NOTE_KINDS.filter((k) => notes.some((n) => n.kind === k.kind))
  const filter = picked !== 'all' && used.length > 1 && used.some((k) => k.kind === picked) ? picked : 'all'
  const sorted = [...notes]
    .filter((n) => filter === 'all' || n.kind === filter)
    .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at) || b.id - a.id)
  const top = filter === 'all' ? sorted.filter((n) => fresh[n.id]) : []
  const rest = sorted.filter((n) => !top.includes(n))
  const card = (note: TripNote) => (
    <NoteCard key={note.id} note={note} fresh={fresh[note.id]} replying={replyTo === note.id} onReply={(open) => setReplyTo(open ? note.id : null)} />
  )

  return (
    <>
      {used.length > 1 && (
        <div role="group" aria-label="종류별로 보기" className="flex gap-1.5 overflow-x-auto px-5 pt-0.5 pb-2.5 [scrollbar-width:none] *:shrink-0">
          <Chip kind="filter" pressed={filter === 'all'} onClick={() => setFilter('all')}>
            전체
          </Chip>
          {used.map((k) => (
            <Chip key={k.kind} kind="filter" pressed={filter === k.kind} onClick={() => setFilter(k.kind)}>
              {k.name}
            </Chip>
          ))}
        </div>
      )}
      {top.map(card)}
      {filter === 'all' && (!viewer || bundle.trip.travel_tips) && (
        <>
          <Gap />
          <section className="px-5 py-3.5">
            <h3 className="flex items-center gap-2 font-bold">
              <Icon name="note" size={20} />
              여행 팁과 메모
              <TextButton className="ml-auto" locked={locked} onClick={() => !blocked() && tips.open()}>
                {bundle.trip.travel_tips ? '고치기' : '적기'}
              </TextButton>
            </h3>
            {bundle.trip.travel_tips ? (
              <p className="whitespace-pre-wrap">{bundle.trip.travel_tips}</p>
            ) : (
              <p className="text-13 text-ink-2">둘이 기억해 둘 이야기를 적어 두세요.</p>
            )}
          </section>
        </>
      )}
      {rest.map(card)}
      {notes.length === 0 && (
        <>
          <Gap />
          <Empty title="아직 올린 정보가 없어요">{!viewer && '예약 번호, 맛집 링크, 주의할 점처럼 서로 알려 주고 싶은 것을 올려요.'}</Empty>
        </>
      )}
    </>
  )
}

function NoteCard({ note, fresh, replying, onReply }: {
  note: TripNote
  fresh?: '글' | '답글'
  replying: boolean
  onReply: (open: boolean) => void
}) {
  const { bundle, me } = useTrip()
  const { blocked, save, locked } = useTripSave()
  const { say, remove } = useNotify()
  const sheet = useBackLayer('note')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const person = (id: number | null) => bundle.people.find((p) => p.id === id)
  const tag = (id: number | null) => {
    const p = person(id)
    return p && <PersonTag name={p.name} me={p.id === me.personId} />
  }
  const kind = NOTE_KINDS.find((k) => k.kind === note.kind) ?? NOTE_KINDS[4]
  const link = note.url ? linkText(note.url) : null
  const time = note.booking_time?.slice(0, 5)
  const day = note.booking_date ? `${monthDay(note.booking_date)} ${weekday(note.booking_date)}` : null

  const send = async (value: string) => {
    if (!value.trim() || busy || blocked()) return
    setBusy(true)
    const done = await save(() => orGone(createReply(note.id, { text: value.trim(), author_id: me.personId })))
    setBusy(false)
    if (!done.ok) return
    if (done.value === GONE) return say('지워진 글이에요.')
    setText('')
    onReply(false)
  }

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      say('예약번호를 복사했어요.')
    } catch {
      say('복사하지 못했어요. 길게 눌러 복사해 주세요.')
    }
  }

  return (
    <>
      <Gap />
      <article id={`note-${note.id}`} tabIndex={-1} className="px-5 pt-4 pb-2.5 outline-none!">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-ink-2">
          {tag(note.author_id)}
          <span>{agoText(localDate(new Date(note.created_at)))}</span>
          <span className="inline-flex items-center gap-1 text-ink">
            <Icon name={kind.icon} size={18} />
            {kind.name}
          </span>
          {note.is_pinned && (
            <span className="inline-flex items-center gap-1 text-ink">
              <Icon name="pin" size={18} />
              고정
            </span>
          )}
          {fresh && <span className="rounded bg-ink px-2 leading-5.5 font-bold text-white">새 {fresh}</span>}
          <IconButton icon="more" label={`${note.title} 고치기`} locked={locked} className="-my-1.5 -mr-3 ml-auto text-ink" onClick={() => !blocked() && sheet.open(String(note.id))} />
        </div>
        <h3 className="mt-1.5 text-18 font-bold">{note.title}</h3>
        {note.body && <p className="mt-1 whitespace-pre-wrap">{note.body}</p>}
        {(day || time || note.booking_code) && (
          <Ticket date={day ?? time ?? '예약'} time={day ? (time ?? '시각 없음') : undefined} code={note.booking_code} onCopy={() => void copy(note.booking_code!)} />
        )}
        {link && (
          <a href={note.url!} target="_blank" rel="noopener noreferrer" className="mt-2.5 flex min-h-12 items-center gap-2.5 rounded-ctl border-[1.5px] border-field px-3 py-2 text-15 font-bold no-underline">
            <Icon name="link" size={20} />
            <span className="min-w-0 flex-1">{link}</span>
            <Icon name="right" size={18} />
          </a>
        )}
        {note.url && !link && <p className="mt-2 text-14 text-ink-2">{note.url}</p>}
        {note.replies.length > 0 && (
          <ul className="mt-2.5 grid gap-2">
            {note.replies.map((r) => (
              <li key={r.id} className="flex items-start gap-2 text-15">
                {tag(r.author_id)}
                <span className="min-w-0 flex-1 whitespace-pre-wrap">{r.text}</span>
                {me.personId !== null && r.author_id === me.personId && (
                  <IconButton icon="close" label="내 답글 지우기" locked={locked} className="-my-2.5 -mr-3 text-ink-2" onClick={() => void remove('note_reply', r.id, '답글')} />
                )}
              </li>
            ))}
          </ul>
        )}
        {replying ? (
          <form
            className="mt-2"
            onSubmit={(e) => {
              e.preventDefault()
              void send(text)
            }}
          >
            <div role="group" aria-label="빠른 답" className="flex flex-wrap gap-2">
              {QUICK.map((q) => (
                <Chip key={q} disabled={busy} onClick={() => void send(q)}>
                  {q}
                </Chip>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input autoFocus aria-label="답글" placeholder="짧게 답하기" maxLength={300} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className={cx(inputClass, 'flex-1')} />
              <Button type="submit" variant="primary" locked={locked} busy={busy} className="shrink-0">
                올리기
              </Button>
            </div>
          </form>
        ) : (
          <TextButton icon="reply" locked={locked} onClick={() => !blocked() && onReply(true)}>
            답글
          </TextButton>
        )}
      </article>
    </>
  )
}
