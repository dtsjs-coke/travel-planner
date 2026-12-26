/** `choices` 시트: 내가 추가한 지출 종류(`cat`)나 결제 수단(`method`)의 이름을 고치고 지운다. */
import { useState } from 'react'
import { deleteChoice, updateChoice } from '../../api/choices'
import { Button, TextButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { inputClass } from '../../components/ui/inputClass'
import { ConfirmSheet, Sheet } from '../../components/ui/Sheet'
import { useNotify } from '../../hooks/useNotify'
import { cut, josa } from '../../lib/korean'
import type { Choice } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTripOptional, useTripSave } from '../shell/tripContext'

export function ChoicesSheet({ value, close }: SheetViewProps) {
  const trip = useTripOptional()
  if (!trip) return null
  return <List kind={value === 'method' ? 'payment_method' : 'expense_category'} close={close} />
}

function List({ kind, close }: { kind: 'payment_method' | 'expense_category'; close: () => void }) {
  const { bundle } = useTripOptional()!
  const { save, blocked, locked } = useTripSave()
  const [asking, setAsking] = useState<Choice | null>(null)
  const [busy, setBusy] = useState(false)
  const mine = bundle.choices.filter((c) => c.kind === kind && c.key === null && !c.is_archived)
  const { say } = useNotify()
  /** 고친 이름만(id → 이름) */
  const [names, setNames] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const changed = mine.filter((c) => names[c.id] !== undefined && names[c.id].trim() !== c.name)

  const submit = async () => {
    if (busy || blocked()) return
    if (!changed.length) return close()
    if (changed.some((c) => !names[c.id].trim())) return setError('이름을 적어 주세요.')
    setBusy(true)
    const done = await save(async () => {
      for (const c of changed) await updateChoice(c.id, { name: names[c.id].trim() })
    })
    setBusy(false)
    if (!done.ok) return
    close()
    say('저장했어요')
  }

  const erase = async () => {
    if (!asking || busy) return
    setBusy(true)
    const done = await save(() => deleteChoice(asking.id))
    setBusy(false)
    if (done.ok) setAsking(null)
  }

  return (
    <Sheet
      title={kind === 'payment_method' ? '결제 수단 고치기' : '지출 종류 고치기'}
      sub="내가 추가한 것만 고칠 수 있어요."
      unsaved={changed.length > 0}
      onSubmit={() => void submit()}
      footer={mine.length > 0 && <Button type="submit" variant="primary" locked={locked} busy={busy && !asking}>저장</Button>}
    >
      {mine.map((c) => (
        <Line
          key={c.id}
          choice={c}
          name={names[c.id] ?? c.name}
          onName={(name) => {
            setError('')
            setNames((all) => ({ ...all, [c.id]: name }))
          }}
          onErase={() => !blocked() && setAsking(c)}
        />
      ))}
      {error && <p role="alert" className="mt-2 text-14 font-bold text-red">{error}</p>}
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

function Line({ choice, name, onName, onErase }: { choice: Choice; name: string; onName: (name: string) => void; onErase: () => void }) {
  const { locked } = useTripSave()
  return (
    <div className="flex items-center gap-3 border-t border-line py-2 first:border-t-0 first:pt-0">
      <input aria-label={`${choice.name} 이름`} maxLength={20} disabled={locked} value={name} onChange={(e) => onName(e.target.value)} className={cx(inputClass, 'flex-1')} />
      <TextButton danger icon="trash" locked={locked} onClick={onErase}>
        지우기
      </TextButton>
    </div>
  )
}
