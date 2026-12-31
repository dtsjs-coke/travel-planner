/** 종류 단추: 범례이면서 켜고 끄는 단추(6.7의 3). 표식, 이름, 개수가 함께 있다. */
import { Icon } from '../../components/ui/Icon'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { cx } from '../../components/ui/cx'
import { useViewer, useAuth } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import type { Choice, NearbyKey } from '../../types/models'
import { useTripSave } from '../shell/tripContext'
import { counted, isNearbyKind } from './model'
import { useOpenReg } from './regDraft'
import type { Find } from './useFind'

const CHIP = 'flex min-h-11 shrink-0 items-center gap-1.5 rounded-ctl border-[1.5px] px-2 text-14 leading-tight'
const EXTRA = cx(CHIP, 'border-dashed border-field font-bold')

/** `scroll`이면 한 줄로 옆으로 민다(목록 화면과 낮은 휴대폰) */
export function KindBar({ find, scroll }: { find: Find; scroll?: boolean }) {
  const kindSheet = useBackLayer('kind')
  const openReg = useOpenReg()
  const { blocked, locked } = useTripSave()
  const viewer = useViewer()
  const owner = useAuth().role === 'edit'
  const anyOn = find.kinds.some((k) => !find.off.includes(k.id))

  const countText = (kind: Choice, n: number) => {
    const key = kind.key as NearbyKey
    if (find.savedOnly || !isNearbyKind(kind)) return String(n)
    if (find.failed.includes(key)) return '못 찾음'
    return `${n}${find.results[key]?.truncated ? '+' : ''}`
  }

  return (
    <div
      role="group"
      aria-label="종류. 누르면 지도에서 켜고 꺼요"
      className={cx(
        'flex shrink-0 gap-1.5 px-3 pb-2',
        scroll ? 'overflow-x-auto [scrollbar-width:none]' : 'flex-wrap short:flex-nowrap short:overflow-x-auto short:[scrollbar-width:none]',
      )}
    >
      {!viewer && (
        <button type="button" aria-disabled={locked || undefined} onClick={() => !blocked() && openReg()} className={cx(EXTRA, 'hidden tiny:flex')}>
          <Icon name="plus" size={18} />직접 등록
        </button>
      )}
      {find.kinds.map((kind) => {
        const n = find.items.filter((i) => i.kind.id === kind.id && counted(i, find.circle, find.searched, find.savedOnly)).length
        if ((viewer || kind.key === 'other') && n === 0) return null
        const on = !find.off.includes(kind.id)
        return (
          <button
            key={kind.id}
            type="button"
            aria-pressed={on}
            onClick={() => find.patch({ off: on ? [...find.off, kind.id] : find.off.filter((x) => x !== kind.id) })}
            className={cx(CHIP, on ? 'border-field bg-paper' : 'border-line bg-ground text-ink-2')}
          >
            <PlaceMark icon={kind.icon} color={kind.color} size={24} off={!on} />
            <span className={cx(!on && 'line-through')}>{kind.name}</span>
            <b className="whitespace-nowrap">{countText(kind, n)}</b>
          </button>
        )
      })}
      {owner && (
        <button type="button" aria-disabled={locked || undefined} onClick={() => !blocked() && kindSheet.open()} className={EXTRA}>
          <Icon name="plus" size={18} />새 종류
        </button>
      )}
      <button
        type="button"
        onClick={() => find.patch({ off: anyOn ? find.kinds.map((k) => k.id) : [] })}
        className="min-h-11 shrink-0 px-1 text-14 font-bold underline decoration-[1.5px] underline-offset-4"
      >
        {anyOn ? '모두 끄기' : '모두 켜기'}
      </button>
    </div>
  )
}
