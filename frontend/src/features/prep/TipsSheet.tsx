/** `tips` 시트: 여행 팁과 메모(`travel_tips`). 저절로 저장한다. */
import { updateTrip } from '../../api/trips'
import { cx } from '../../components/ui/cx'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { SaveState } from '../../components/ui/Status'
import { useAuth } from '../../context/AuthContext'
import { useAutoText } from '../../hooks/useAutoText'
import { lockReason } from '../../lib/lockReason'
import { useTripOptional, useTripSave } from '../shell/tripContext'

export function TipsSheet() {
  return useTripOptional() ? <Editor /> : null
}

function Editor() {
  const { bundle } = useTripOptional()!
  const { save, locked } = useTripSave()
  const { canEdit, online } = useAuth()
  const { text, setText, status, flush } = useAutoText(bundle.trip.travel_tips ?? '', async (value) =>
    (await save(() => updateTrip(bundle.trip.id, { travel_tips: value }))).ok,
  )
  return (
    <Sheet title="여행 팁과 메모" sub={<SaveState status={status} onRetry={() => void flush()} />}>
      {locked && <p className="mb-2 text-14">{lockReason(online, canEdit)}</p>}
      <textarea
        data-autofocus
        aria-label="여행 팁과 메모"
        placeholder="둘이 기억해 둘 이야기"
        rows={8}
        maxLength={5000}
        disabled={locked}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={cx(inputClass, 'max-h-[50dvh] resize-none [field-sizing:content] min-h-48')}
      />
    </Sheet>
  )
}
