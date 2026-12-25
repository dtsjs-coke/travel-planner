/** 첫 화면의 여행 칸(6.2). 가장 가까운 여행 하나만 크게 보인다. */
import { useNavigate } from 'react-router-dom'
import { updateItem } from '../../api/items'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { cx } from '../../components/ui/cx'
import { RouteLine } from '../../components/ui/RouteLine'
import { Row, Rows } from '../../components/ui/Row'
import { StationSign } from '../../components/ui/StationSign'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { useSave } from '../../hooks/useSave'
import { useTripBundle } from '../../hooks/useTripBundle'
import { useWhoAmI } from '../../hooks/useWhoAmI'
import { addDays, monthDay, nightsText, rangeText } from '../../lib/dates'
import { dayColor } from '../../lib/dayColors'
import { cut, josa } from '../../lib/korean'
import { daysBetween, localDate, tripStatus } from '../../lib/travelCalc'
import { directionsUrl } from '../../lib/travelText'
import type { TripBundle, TripListItem } from '../../types/models'
import { openTrip } from '../shell/openTrip'
import { freshNotes, useSeenAt } from '../prep/unseen'
import { baseMoney } from '../spend/money'

export function TripHero({ trip }: { trip: TripListItem }) {
  const result = useTripBundle(trip.id)
  const navigate = useNavigate()
  const menu = useBackLayer('menu')
  const status = tripStatus(trip)
  const start = trip.start_date ?? trip.end_date ?? localDate()
  const total = daysBetween(start, trip.end_date ?? start) + 1
  const todayIndex = status.phase === 'ongoing' ? status.dayNumber - 1 : -1
  const days = Array.from({ length: total }, (_, i) => {
    const date = addDays(start, i)
    return { date, count: result.data?.days.find((d) => d.date === date)?.items.length }
  })

  const when =
    status.phase === 'ongoing'
      ? `여행 ${status.dayNumber}일차`
      : status.phase === 'upcoming' && status.daysUntil === 1
        ? '내일 떠나요'
        : status.phase === 'upcoming'
          ? `${status.daysUntil}일 뒤에 떠나요`
          : ''

  return (
    <div className="pt-3">
      <div className="px-5">
        <p className="font-bold">{when}</p>
        <div className="flex items-start gap-2">
          <h2 className="mt-0.5 min-w-0 flex-1 text-[34px] leading-[1.2] font-bold tracking-[-0.02em] break-words">{trip.name}</h2>
          <IconButton icon="more" label={`${trip.name} 더보기`} className="-mr-3" onClick={() => menu.open(String(trip.id))} />
        </div>
        <p className="mt-0.5 text-ink-2">
          {rangeText(trip.start_date, trip.end_date)}, {nightsText(total)}
        </p>
      </div>
      <RouteLine className="mt-4" days={days} selected={todayIndex >= 0 ? todayIndex : null} onSelect={(i) => openTrip(navigate, trip.id, { day: i })} />
      {result.data ? (
        <HeroBody bundle={result.data} todayIndex={todayIndex} readOnly={result.readOnly} />
      ) : (
        <div className="px-5 pb-4">
          <Button variant="primary" wide className="mt-3.5" onClick={() => openTrip(navigate, trip.id)}>
            일정 보기
          </Button>
        </div>
      )}
    </div>
  )
}

function HeroBody({ bundle, todayIndex, readOnly }: { bundle: TripBundle; todayIndex: number; readOnly: boolean }) {
  const navigate = useNavigate()
  const { save, blocked, locked } = useSave({ readOnly })
  const { show } = useNotify()
  const viewer = useViewer()
  const me = useWhoAmI(bundle.people)
  const tripId = bundle.trip.id
  const since = useSeenAt(tripId)
  const today = localDate()
  const items = todayIndex >= 0 ? [...(bundle.days.find((d) => d.date === today)?.items ?? [])].sort((a, b) => a.position - b.position) : []
  const nextIndex = items.findIndex((i) => !i.visited_at)
  const next = items[nextIndex]

  const visit = async () => {
    if (!next) return
    const done = await save(() => updateItem(next.id, { is_visited: true }))
    if (done.ok) {
      show({ text: `${cut(next.title)}, 다녀왔어요`, undo: async () => (await save(() => updateItem(next.id, { is_visited: false }))).ok })
    }
  }

  // 안 본 글이 있으면 글을, 없으면 답글을 알린다.
  const fresh = freshNotes(bundle.notes, me.personId, since)
  const unseen = Object.keys(fresh).length
  const posts = bundle.notes.filter((n) => fresh[n.id] === '글')
  const newest = (posts.length ? posts : bundle.notes.filter((n) => fresh[n.id])).at(-1)
  const writer = posts.length ? newest?.author_id : newest?.replies.filter((r) => r.author_id !== me.personId).at(-1)?.author_id
  const who = bundle.people.find((p) => p.id === writer)?.name
  const newsTitle = !who
    ? `새 ${posts.length ? '글' : '답글'} ${unseen}개`
    : posts.length
      ? `${who}${josa(who, '이', '가')} 새 글 ${posts.length}개를 올렸어요`
      : `${who}${josa(who, '이', '가')} 답글을 달았어요`

  const spent = bundle.expenses.filter((e) => e.spent_on === today).reduce((sum, e) => sum + (e.base_amount ?? 0), 0)
  const mine = bundle.checklist
    .filter((c) => !c.is_checked && (c.assignee_id === null || c.assignee_id === me.personId))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))

  return (
    <>
      <div className="px-5 pb-1">
        {next ? (
          <>
            <div className="mt-4">
              <StationSign name={next.title} color={dayColor(todayIndex)} left={items[nextIndex - 1]?.title} right={items[nextIndex + 1]?.title} />
            </div>
            <div className={cx('mt-3 grid gap-2', !viewer && 'grid-cols-2 narrow:grid-cols-1')}>
              <LinkButton variant="primary" icon="nav" href={directionsUrl(next)}>길찾기</LinkButton>
              <Button icon="check" locked={locked} onClick={() => void visit()}>다녀왔어요</Button>
            </div>
          </>
        ) : (
          <Button variant="primary" wide className="mt-3.5" onClick={() => openTrip(navigate, tripId)}>
            일정 보기
          </Button>
        )}
      </div>
      <Rows className="mt-3 border-t border-line empty:hidden">
        {todayIndex >= 0 && (
          <Row
            icon="route"
            title="오늘 일정"
            sub={`${items.length}곳 중 ${items.filter((i) => i.visited_at).length}곳 다녀왔어요`}
            onClick={() => openTrip(navigate, tripId)}
          />
        )}
        {todayIndex >= 0 && (
          <Row
            icon="receipt"
            title="지출 적기"
            sub={spent ? `오늘 ${baseMoney(bundle)(spent)} 썼어요` : '오늘 적은 지출이 없어요'}
            end={<Icon name="plus" size={20} className="text-ink-2" />}
            locked={locked}
            onClick={() => !blocked() && openTrip(navigate, tripId, { tab: 'spend', sheet: { name: 'spend' } })}
          />
        )}
        {unseen > 0 && (
          <Row icon="reply" title={newsTitle} sub={newest?.title} onClick={() => openTrip(navigate, tripId, { tab: 'prep', prep: 'info' })} />
        )}
        {!viewer && todayIndex < 0 && mine.length > 0 && (
          <Row
            icon="prep"
            title={`내가 챙길 것 ${mine.length}개`}
            sub={`${mine[0].text}${mine[0].due_date ? `, ${monthDay(mine[0].due_date)}까지` : ''}`}
            onClick={() => openTrip(navigate, tripId, { tab: 'prep', prep: 'tasks' })}
          />
        )}
      </Rows>
    </>
  )
}

/** 다가오는 여행이 없을 때 */
export function NoNextTrip({ last, locked, onNew }: { last?: TripListItem; locked: boolean; onNew: () => void }) {
  const viewer = useViewer()
  return (
    <div className="pt-3">
      <div className="px-5">
        <h2 className="text-[34px] leading-[1.2] font-bold tracking-[-0.02em]">
          {viewer ? '다가오는 여행이' : '다음 여행은'}
          <br />
          {viewer ? '없어요' : '어디로 갈까요?'}
        </h2>
        <Button variant="primary" wide icon="plus" locked={locked} className="mt-5 mb-1" onClick={onNew}>
          새 여행 만들기
        </Button>
      </div>
      {last && <Settlement trip={last} />}
    </div>
  )
}

function Settlement({ trip }: { trip: TripListItem }) {
  const { data } = useTripBundle(trip.id)
  const navigate = useNavigate()
  if (!data) return null
  const transfer = data.expense_summary.transfers[0]
  const name = (id: number) => data.people.find((p) => p.id === id)?.name ?? '?'
  return (
    <Rows className="mt-4 border-t border-line">
      <Row
        icon="receipt"
        title={`${trip.name} 정산`}
        sub={
          transfer
            ? `${name(transfer.from_person_id)} → ${name(transfer.to_person_id)} ${baseMoney(data)(transfer.amount)}`
            : '주고받을 돈이 없어요'
        }
        onClick={() => openTrip(navigate, trip.id, { tab: 'spend' })}
      />
    </Rows>
  )
}
