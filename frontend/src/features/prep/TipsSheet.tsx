/** `tips` 시트: 여행 팁과 메모(`travel_tips`). 여행마다 하나다. */
import { getTripBundle, updateTrip } from '../../api/trips'
import { Button } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { useAuth } from '../../context/AuthContext'
import { useEdits } from '../../hooks/useEdits'
import { useNotify } from '../../hooks/useNotify'
import { lockReason } from '../../lib/lockReason'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'
import { Clash } from './Clash'
import { GONE } from './edits'

export function TipsSheet({ close }: SheetViewProps) {
  return useTripOptional() ? <Editor close={close} /> : null
}

function Editor({ close }: { close: () => void }) {
  const { bundle } = useTripOptional()!
  const { blocked, save, locked } = useTripSave()
  const { canEdit, online } = useAuth()
  const { show, say } = useNotify()
  const id = bundle.trip.id
  const { form, set, unsaved, busy, clash, submit, settle } = useEdits({
    initial: { travel_tips: bundle.trip.travel_tips ?? '' },
    read: async () => ({ travel_tips: (await getTripBundle(id)).trip.travel_tips ?? '' }),
    send: (patch) => updateTrip(id, patch),
    save,
  })

  const store = async (base?: typeof form) => {
    if (busy || blocked()) return
    const before = await submit(base)
    if (!before) return
    if (before === GONE) return say('지워진 여행이에요.')
    close()
    if (Object.keys(before).length) show({ text: '메모를 저장했어요', undo: async () => (await save(() => updateTrip(id, before))).ok })
  }

  return (
    <Sheet
      title="여행 팁과 메모"
      unsaved={unsaved}
      onSubmit={() => void store()}
      footer={<Button type="submit" variant="primary" locked={locked} busy={busy}>{busy ? '저장하는 중' : '저장'}</Button>}
    >
      {locked && <p className="mb-2 text-14">{lockReason(online, canEdit)}</p>}
      <textarea
        data-autofocus
        aria-label="여행 팁과 메모"
        placeholder="둘이 기억해 둘 이야기"
        rows={8}
        maxLength={5000}
        disabled={locked}
        value={form.travel_tips}
        onChange={(e) => set({ travel_tips: e.target.value })}
        className={cx(inputClass, 'max-h-[50dvh] resize-none [field-sizing:content] min-h-48')}
      />
      {clash && (
        <Clash name="여행 팁과 메모" rows={[{ label: '바뀐 내용', value: clash.theirs.travel_tips }]} onMine={() => void store(settle(false))} onTheirs={() => void settle(true)} />
      )}
    </Sheet>
  )
}
