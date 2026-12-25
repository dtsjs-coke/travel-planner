/** 첫 화면(6.2). PC는 두 칸(3:2)이고 지난 여행이 오른쪽이다. */
import { useNavigate } from 'react-router-dom'
import { IconButton, TextButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Gap, LinkRow, Row } from '../../components/ui/Row'
import { MiniRoute } from '../../components/ui/RouteLine'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useSave } from '../../hooks/useSave'
import { useTripList } from '../../hooks/useTripBundle'
import { nightsText, rangeText } from '../../lib/dates'
import { josa } from '../../lib/korean'
import { tripStatus } from '../../lib/travelCalc'
import type { TripListItem } from '../../types/models'
import { CopyBanner, CopyGate } from '../shell/CopyGate'
import { paths } from '../shell/paths'
import { SheetHost } from '../shell/SheetHost'
import { useAskWho } from '../shell/useAskWho'
import { memberNames, usePeople } from './queries'
import { NoNextTrip, TripHero } from './TripHero'

export default function HomePage() {
  const result = useTripList()
  const settings = useBackLayer('settings')
  const people = usePeople()
  useAskWho(people.data, !result.readOnly)
  const [a, b] = memberNames(people.data)
  return (
    <div className="flex h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-282 shrink-0 items-center gap-2 pt-3 pr-4 pb-2 pl-5">
        <h1 className="min-w-0 flex-1 text-18 font-bold">{`${a}${josa(a, '이와', '와')} ${b}${josa(b, '이의', '의')} 여행`}</h1>
        <TextButton onClick={() => settings.open()}>설정</TextButton>
      </header>
      <CopyBanner result={result} />
      <main className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <CopyGate result={result}>{(trips) => <Home trips={trips} readOnly={result.readOnly} />}</CopyGate>
      </main>
      <SheetHost />
    </div>
  )
}

const startOf = (t: TripListItem) => t.start_date ?? t.end_date ?? ''

function Home({ trips, readOnly }: { trips: TripListItem[]; readOnly: boolean }) {
  const { blocked, locked } = useSave({ readOnly })
  const viewer = useViewer()
  const navigate = useNavigate()
  const editSheet = useBackLayer('edit')
  const phase = (t: TripListItem) => tripStatus(t).phase
  const coming = trips.filter((t) => phase(t) === 'upcoming' || phase(t) === 'ongoing').sort((a, b) => startOf(a).localeCompare(startOf(b)))
  const past = trips.filter((t) => phase(t) === 'past').sort((a, b) => startOf(b).localeCompare(startOf(a)))
  const undated = trips.filter((t) => phase(t) === 'undated')
  const [hero, ...rest] = coming
  const newTrip = () => !blocked() && void navigate(paths.newTrip())
  const years = [...new Set(past.map((t) => startOf(t).slice(0, 4)))]

  return (
    <div className="pb-8 md:mx-auto md:grid md:max-w-282 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start md:gap-x-12">
      <section className="min-w-0">
        {hero ? <TripHero key={hero.id} trip={hero} /> : <NoNextTrip last={past[0]} locked={locked} onNew={newTrip} />}
        <Gap className="md:hidden" />
        {rest.length > 0 && (
          <>
            <SectionTitle>그다음 여행</SectionTitle>
            <TripLines trips={rest} />
          </>
        )}
        {hero && <Row icon={<PlusStation />} title="새 여행 만들기" end={null} locked={locked} onClick={newTrip} />}
        {undated.length > 0 && (
          <>
            <SectionTitle>날짜를 정하지 않은 여행</SectionTitle>
            <TripLines trips={undated} onOpen={viewer ? undefined : (t) => !blocked() && editSheet.open(String(t.id))} />
          </>
        )}
      </section>
      {past.length > 0 && (
        <section className="min-w-0 md:[&>h2:first-child]:pt-3.5">
          <Gap className="mt-2 md:hidden" />
          <SectionTitle>지난 여행</SectionTitle>
          {years.map((year) => (
            <div key={year}>
              <h3 className="px-5 pt-3 text-14 font-bold text-ink-2">{year}년</h3>
              <TripLines trips={past.filter((t) => startOf(t).startsWith(year))} mini />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

function SectionTitle({ children }: { children: string }) {
  return <h2 className="px-5 pt-6 pb-1 text-16 font-bold">{children}</h2>
}

function PlusStation() {
  return (
    <i aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full border-[2.5px] border-dashed border-field not-italic">
      <Icon name="plus" size={16} />
    </i>
  )
}

function TripLines({ trips, mini, onOpen }: { trips: TripListItem[]; mini?: boolean; onOpen?: (trip: TripListItem) => void }) {
  const menu = useBackLayer('menu')
  return (
    <ul className="divide-y divide-line">
      {trips.map((t) => {
        const range = rangeText(t.start_date, t.end_date)
        const sub = [range, range && t.day_count ? nightsText(t.day_count) : '', `${t.place_count}곳`].filter(Boolean).join(', ')
        const title = <span className="break-words">{t.name}</span>
        const below = (
          <>
            {sub}
            {mini && t.day_count > 0 && <MiniRoute days={t.day_count} />}
          </>
        )
        return (
          <li key={t.id} className="flex items-center pr-2">
            <div className="min-w-0 flex-1">
              {onOpen ? (
                <Row title={title} sub={below} end={null} className="pr-2" onClick={() => onOpen(t)} />
              ) : (
                // `fromList`는 여행을 지운 뒤 첫 화면으로 돌아갈 때 쓴다(13.4).
                <LinkRow to={paths.trip(t.id)} state={{ fromList: true }} title={title} sub={below} end={null} className="pr-2" />
              )}
            </div>
            <IconButton icon="more" label={`${t.name} 더보기`} onClick={() => menu.open(String(t.id))} />
          </li>
        )
      })}
    </ul>
  )
}
