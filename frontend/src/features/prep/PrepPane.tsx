/** 준비 탭(명세 6.8): 정보 모음 | 할 일·준비물. PC는 7:5 두 칸. */
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Segmented } from '../../components/ui/Chip'
import { Dock, Pane } from '../../components/ui/Layout'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import type { TripEntryState } from '../shell/openTrip'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { InfoColumn } from './InfoColumn'
import { TaskColumn } from './TaskColumn'
import { freshNotes, markSeen, useSeenAt, type Fresh } from './unseen'

export function PrepPane() {
  const note = useBackLayer('note')
  const desktop = useIsDesktop()
  const { blocked, locked } = useTripSave()
  const { bundle, tripId, me } = useTrip()
  // 첫 화면의 "새 글", "챙길 것" 줄에서 오면 그쪽을 먼저 보인다.
  const entry = (useLocation().state as TripEntryState | null)?.prep
  const [view, setView] = useTripState<'info' | 'tasks'>('prep.view', entry ?? 'info')
  const since = useSeenAt(tripId)
  const showInfo = desktop || view === 'info'

  // 한 번 보면 숫자는 사라지지만, 표시는 이 탭을 나갈 때까지 남는다.
  const [kept, setKept] = useState<Fresh>({})
  const now = showInfo ? freshNotes(bundle.notes, me.personId, since) : {}
  const fresh: Fresh = { ...kept, ...now }
  if (Object.keys(now).some((id) => kept[Number(id)] !== now[Number(id)])) setKept(fresh)
  useEffect(() => {
    if (showInfo) markSeen(tripId, bundle.notes)
  }, [showInfo, tripId, bundle.notes])

  const unseen = Object.values(freshNotes(bundle.notes, me.personId, since))
  const left = bundle.checklist.filter((x) => !x.is_checked).length
  const dock = <Dock label="정보 올리기" locked={locked} onClick={() => !blocked() && note.open()} />

  if (desktop) {
    return (
      <div className="mx-auto grid min-h-0 w-full max-w-[1180px] flex-1 grid-cols-[minmax(0,7fr)_minmax(0,5fr)] grid-rows-[minmax(0,1fr)]">
        <Pane label="정보 모음" dock={dock}>
          <h2 className="px-5 pt-5.5 pb-3 text-22 font-bold">정보 모음</h2>
          <InfoColumn fresh={fresh} />
        </Pane>
        <Pane label="할 일·준비물" className="border-l border-line">
          <h2 className="px-5 pt-5.5 pb-3 text-22 font-bold">할 일·준비물</h2>
          <TaskColumn />
        </Pane>
      </div>
    )
  }
  const newWord = unseen.every((x) => x === '답글') ? '답글' : '글'
  return (
    <>
      <Segmented
        label="준비에서 볼 것"
        className="mx-5 mt-1 mb-2"
        value={view}
        onChange={setView}
        options={[
          { value: 'info', label: unseen.length ? `정보 모음 (새 ${newWord} ${unseen.length})` : '정보 모음' },
          { value: 'tasks', label: left ? `할 일·준비물 ${left}` : '할 일·준비물' },
        ]}
      />
      {view === 'info' ? (
        <Pane key="info" label="정보 모음" dock={dock}>
          <InfoColumn fresh={fresh} />
        </Pane>
      ) : (
        <Pane key="tasks" label="할 일·준비물">
          <TaskColumn />
        </Pane>
      )}
    </>
  )
}
