/** 할 일·준비물에서 함께 쓰는 것. */
import { updateChecklistItem, type ChecklistItemUpdateInput } from '../../api/checklist'
import { useNotify } from '../../hooks/useNotify'
import { monthDay } from '../../lib/dates'
import { cut } from '../../lib/korean'
import { daysBetween, localDate } from '../../lib/travelCalc'
import type { ChecklistItem } from '../../types/models'
import { useTripSave } from '../shell/tripContext'
import { GONE, orGone } from './edits'

export function dueText(due: string): string {
  const n = daysBetween(localDate(), due)
  return n < 0 ? `${-n}일 지남` : n === 0 ? '오늘까지' : n === 1 ? '내일까지' : `${monthDay(due)}까지`
}

/** 화면을 먼저 바꾸고 보낸다. 체크하면 되돌리기 알림을 띄운다. */
export function useTaskPatch() {
  const { optimistic } = useTripSave()
  const { show, say } = useNotify()
  const patch = async (id: number, input: ChecklistItemUpdateInput) => {
    const done = await optimistic(
      (bundle) => ({ ...bundle, checklist: bundle.checklist.map((x) => (x.id === id ? { ...x, ...input } : x)) }),
      () => orGone(updateChecklistItem(id, input)),
    )
    if (!done.ok || done.value !== GONE) return done
    say('지워진 항목이에요.')
    return { ok: false as const }
  }
  const check = async (item: ChecklistItem, checked: boolean) => {
    const done = await patch(item.id, { is_checked: checked })
    if (done.ok && checked) show({ text: `${cut(item.text)}, 챙겼어요`, undo: async () => (await patch(item.id, { is_checked: false })).ok })
  }
  return { patch, check }
}
