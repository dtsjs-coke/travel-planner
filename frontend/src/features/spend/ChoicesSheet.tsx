/** `choices` 시트: 내가 추가한 지출 종류(`cat`)나 결제 수단(`method`)의 이름을 고치고 지운다. */
import { useState } from 'react'
import { deleteChoice, updateChoice } from '../../api/choices'
import { TextButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { inputClass } from '../../components/ui/inputClass'
import { ConfirmSheet, Sheet } from '../../components/ui/Sheet'
import { SaveState } from '../../components/ui/Status'
import { useAutoText } from '../../hooks/useAutoText'
import { cut, josa } from '../../lib/korean'
import type { Choice } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'

export function ChoicesSheet({ value }: SheetViewProps) {
  const trip = useTripOptional()
  if (!trip) return null
  return <List kind={value === 'method' ? 'payment_method' : 'expense_category'} />
}

function List({ kind }: { kind: 'payment_method' | 'expense_category' }) {
  const { bundle } = useTripOptional()!
  const { save, blocked, locked } = useTripSave()
  const [asking, setAsking] = useState<Choice | null>(null)
  const [busy, setBusy] = useState(false)
  const mine = bundle.choices.filter((c) => c.kind === kind && c.key === null && !c.is_archived)

  const erase = async () => {
    if (!asking || busy) return
    setBusy(true)
    const done = await save(() => deleteChoice(asking.id))
    setBusy(false)
    if (done.ok) setAsking(null)
  }

  return (
    <Sheet title={kind === 'payment_method' ? '결제 수단 고치기' : '지출 종류 고치기'} sub="내가 추가한 것만 고칠 수 있어요. 저절로 저장돼요.">
      {mine.map((c) => (
        <Line key={c.id} choice={c} onErase={() => !blocked() && setAsking(c)} />
      ))}
      <p className="mt-3 text-13 text-ink-2">{mine.length ? '지워도 이미 적은 지출에는 이름이 남아요.' : '추가한 것이 없어요.'}</p>
      {asking && (
        <ConfirmSheet
          danger
          title={`${cut(asking.name, 10)}${josa(asking.name, '을', '를')} 지울까요?`}
          confirmLabel="지우기"
          busy={busy}
          locked={locked}
          onClose={() => setAsking(null)}
          onConfirm={() => void erase()}
        >
          <p>되돌릴 수 없어요. 이미 적은 지출에는 이름이 남아요.</p>
        </ConfirmSheet>
      )}
    </Sheet>
  )
}

function Line({ choice, onErase }: { choice: Choice; onErase: () => void }) {
  const { save, locked } = useTripSave()
  const { text, setText, status, flush } = useAutoText(choice.name, async (value) =>
    value.trim() && value.trim() !== choice.name ? (await save(() => updateChoice(choice.id, { name: value.trim() }))).ok : true,
  )
  return (
    <div className="border-t border-line py-2 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-3">
        <input aria-label={`${choice.name} 이름`} maxLength={20} disabled={locked} value={text} onChange={(e) => setText(e.target.value)} className={cx(inputClass, 'flex-1')} />
        <TextButton danger icon="trash" locked={locked} onClick={onErase}>
          지우기
        </TextButton>
      </div>
      {status !== 'idle' && <SaveState status={status} onRetry={() => void flush()} />}
    </div>
  )
}
