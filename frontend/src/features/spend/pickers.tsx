/** 지출 적기의 문장 단추와 고르는 칸의 작은 부품. */
import type { ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { inputClass } from '../../components/ui/inputClass'

/** 문장 안의 단추. 누르면 바로 아래에 고르는 칸이 열린다. */
export function Say({ name, open, ghost, onClick, label, children }: {
  name: string
  open: boolean
  ghost?: boolean
  onClick: () => void
  label?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      data-fk={`so-${name}`}
      aria-expanded={open}
      aria-label={label}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-11 items-center gap-1 rounded-ctl border-[1.5px] border-transparent bg-ground px-2.5 py-1 text-left leading-tight aria-expanded:border-ink aria-expanded:bg-paper',
        ghost ? 'text-ink-2' : 'font-bold',
      )}
    >
      {children}
      <Icon name="down" size={16} className="text-ink-2" />
    </button>
  )
}

export function Picker({ children }: { children: ReactNode }) {
  return <div className="mb-1 border-b border-line pt-1 pb-3.5">{children}</div>
}

export function Chips({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2 *:min-w-13">
      {children}
    </div>
  )
}

export function AddChip({ pressed, onClick, children = '추가' }: { pressed: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <Chip kind="toggle" aria-expanded={pressed} onClick={onClick} className="font-normal!">
      <Icon name="plus" size={18} />
      {children}
    </Chip>
  )
}

/** 고르는 칸 안의 "새로 적기". 엔터는 저장이 아니라 추가다. */
export function AddRow({ label, value, onChange, onAdd, maxLength = 20, busy }: {
  label: string
  value: string
  onChange: (value: string) => void
  onAdd: () => void
  maxLength?: number
  busy?: boolean
}) {
  return (
    <div className="mt-2 flex gap-2">
      <input
        autoFocus
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          onAdd()
        }}
        autoComplete="off"
        className={cx(inputClass, 'flex-1')}
      />
      <Button busy={busy} onClick={onAdd}>
        추가
      </Button>
    </div>
  )
}
