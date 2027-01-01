/** 순서 바꾸기. 누를 때는 화면만 바꾸고 0.6초 쉬면 마지막 순서를 한 번 보낸다. */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { reorderItems } from '../../api/items'
import { Button, IconButton } from '../../components/ui/Button'
import { Leg, StopList, StopRow } from '../../components/ui/Stops'
import { useBackLayer } from '../../hooks/useBackLayer'
import { dayColor } from '../../lib/dayColors'
import type { TripBundle } from '../../types/models'
import { useSettings } from '../home/queries'
import { useTrip, useTripSave } from '../shell/tripContext'
import { focusBack } from './focusBack'
import { byPosition, moveOrder, pinLabel, subText } from './stops'
import { useStopDrag } from './useStopDrag'

export function Reorder({ day }: { day: TripBundle['days'][number] }) {
  const { dayIndex } = useTrip()
  const { save, blocked, locked } = useTripSave()
  const reorder = useBackLayer('reorder')
  const sort = useBackLayer('sort')
  const sortEnabled = useSettings().data?.route_sort_enabled
  const [order, setOrder] = useState<number[] | null>(null)
  const saved = byPosition(day.items)
  const items = order
    ? [...order.flatMap((id) => saved.find((i) => i.id === id) ?? []), ...saved.filter((i) => !order.includes(i.id))]
    : saved

  const pending = useRef<number[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const send = useRef(async () => {})
  useEffect(() => {
    send.current = async () => {
      clearTimeout(timer.current)
      const ids = pending.current
      if (!ids) return
      pending.current = null
      await save(() => reorderItems(day.id, ids))
      // 그사이 더 누르지 않았으면 서버가 준 차례를 쓴다(실패했으면 원래 차례로 돌아간다).
      if (!pending.current) setOrder(null)
    }
  })
  const flush = useCallback(() => send.current(), [])
  useEffect(() => () => void flush(), [flush])

  // 글쇠로 들어와도 초점이 문서 처음으로 빠지지 않게 한다. 나갈 때는 `DayPlan`이 되돌려 받는다.
  useEffect(() => {
    document.querySelector<HTMLElement>('[data-reorder-done]')?.focus({ preventScroll: true })
    return () => {
      focusBack.reorder = true
    }
  }, [])

  const move = (from: number, to: number) => {
    if (blocked()) return
    const ids = moveOrder(items, from, to)
    if (!ids) return
    setOrder(ids)
    pending.current = ids
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 600)
    // 끝까지 가서 그 화살표가 꺼지면 반대 화살표에 초점을 둔다.
    const first = !items[to - 1] || pinLabel(items[to - 1])
    if (first || !items[to + 1] || pinLabel(items[to + 1])) {
      const other = first ? 'down' : 'up'
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-move="${other}-${ids[to]}"]`)?.focus())
    }
  }

  const drag = useStopDrag(items, !locked, move)
  const arrow = 'border-[1.5px] border-field'
  return (
    <>
      <div className="flex items-center gap-2 px-5 pt-3 pb-1">
        <h2 className="min-w-0 flex-1 text-18 font-bold">순서 바꾸기</h2>
      </div>
      <div className="flex flex-wrap justify-end gap-2 px-5 pt-1 pb-2">
        {sortEnabled && (
          <Button
            locked={locked}
            onClick={() => {
              if (blocked()) return
              void flush().then(() => sort.open(String(day.id)))
            }}
          >
            가까운 순서로 놓기
          </Button>
        )}
        <Button data-reorder-done variant="primary" onClick={reorder.close}>다 됐어요</Button>
      </div>
      <p className="px-5 text-14 text-ink-2">장소를 길게 눌러 옮기거나 화살표를 누르세요.</p>
      <StopList ref={drag} color={dayColor(dayIndex)} className="pb-3">
        {items.map((item, i) => (
          <Fragment key={item.id}>
            <StopRow
              stopId={item.id}
              no={i + 1}
              name={item.title}
              sub={subText(item)}
              visited={!!item.visited_at}
              first={i === 0}
              last={i === items.length - 1}
              moves={pinLabel(item) ? <b className="pt-2 text-14 text-ink-2">고정</b> :
                <>
                  <IconButton icon="up" label={`${item.title} 위로`} data-move={`up-${item.id}`} className={arrow} disabled={!i || !!pinLabel(items[i - 1])} locked={locked} onClick={() => move(i, i - 1)} />
                  <IconButton icon="down" label={`${item.title} 아래로`} data-move={`down-${item.id}`} className={arrow} disabled={i === items.length - 1 || !!pinLabel(items[i + 1])} locked={locked} onClick={() => move(i, i + 1)} />
                </>
              }
            />
            {i < items.length - 1 && <Leg />}
          </Fragment>
        ))}
      </StopList>
    </>
  )
}
