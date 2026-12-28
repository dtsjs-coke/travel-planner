/** PC의 일정 탭: 날짜 노선 아래에 하루, 한눈에 보기, 순서 바꾸기. 휴대폰은 `PhonePlan`. */
import { Button } from '../../components/ui/Button'
import { Dock, Pane } from '../../components/ui/Layout'
import { RouteLine } from '../../components/ui/RouteLine'
import { Empty } from '../../components/ui/Row'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useTrip, useTripSave } from '../shell/tripContext'
import { DayPlan } from './DayPlan'
import { Overview } from './Overview'
import { Reorder } from './Reorder'

export function NoDates() {
  const { tripId } = useTrip()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const edit = useBackLayer('edit')
  return (
    <Pane label="일정">
      <Empty
        title="날짜를 아직 정하지 않았어요"
        action={!viewer && <Button locked={locked} onClick={() => !blocked() && edit.open(String(tripId))}>날짜 정하기</Button>}
      >
        {!viewer && '날짜를 정하면 장소를 넣을 수 있어요.'}
      </Empty>
    </Pane>
  )
}

export function PlanPane() {
  const { days, dayIndex, setDayIndex } = useTrip()
  const { blocked, locked } = useTripSave()
  const add = useBackLayer('add')
  const reorder = useBackLayer('reorder')
  const day = days[dayIndex]

  if (!days.length) return <NoDates />
  return (
    <section aria-label="일정" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <RouteLine showAll days={days.map((d) => ({ date: d.date, count: d.items.length }))} selected={dayIndex} onSelect={setDayIndex} />
      {/* 날을 바꾸면 맨 위부터 보인다 */}
      <Pane
        key={dayIndex}
        dock={day && !reorder.isOpen && <Dock label="장소나 메모 추가" locked={locked} onClick={() => !blocked() && add.open(String(day.id))} />}
      >
        {!day ? <Overview /> : reorder.isOpen ? <Reorder key={day.id} day={day} /> : <DayPlan day={day} />}
      </Pane>
    </section>
  )
}
