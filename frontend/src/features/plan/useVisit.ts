import { updateItem } from '../../api/items'
import { useNotify } from '../../hooks/useNotify'
import { cut } from '../../lib/korean'
import type { ItineraryItem } from '../../types/models'
import { useTripSave } from '../shell/tripContext'
import { patchItem } from './stops'

/** 다녀왔어요와 꼭 갈 곳: 누르면 바로 바뀌고 실패하면 되돌린다. */
export function useStopToggles() {
  const { optimistic, save, locked } = useTripSave()
  const { show } = useNotify()

  const visit = async (item: ItineraryItem, on: boolean, withUndo = true) => {
    const done = await optimistic(
      (b) => patchItem(b, item.id, { visited_at: on ? new Date().toISOString() : null }),
      () => updateItem(item.id, { is_visited: on }),
    )
    if (done.ok && on && withUndo) {
      show({ text: `${cut(item.title)}, 다녀왔어요`, undo: async () => (await save(() => updateItem(item.id, { is_visited: false }))).ok })
    }
    return done.ok
  }
  const must = (item: ItineraryItem, on: boolean) =>
    optimistic(
      (b) => patchItem(b, item.id, { is_must_visit: on }),
      () => updateItem(item.id, { is_must_visit: on }),
    )

  return { visit, must, locked }
}
