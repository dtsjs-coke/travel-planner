/** 원 크기 막대(6.7의 2). 움직이는 동안에는 원과 개수만 바뀌고 서버를 부르지 않는다. */
import { IconButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { RADII } from './model'
import type { Find } from './useFind'

export function RadiusBar({ find, className }: { find: Find; className?: string }) {
  const at = Math.max(0, RADII.indexOf(find.km))
  const set = (i: number) => find.patch({ km: RADII[Math.max(0, Math.min(RADII.length - 1, i))] })
  return (
    <div className={cx('flex shrink-0 items-center gap-0.5', className)}>
      <output className="min-w-12.5 text-15 font-bold whitespace-nowrap">{find.km}km</output>
      <IconButton icon="minus" label="원 줄이기" disabled={at <= 0} onClick={() => set(at - 1)} />
      <input
        type="range"
        min={0}
        max={RADII.length - 1}
        step={1}
        value={at}
        onChange={(e) => set(Number(e.target.value))}
        aria-label="원 크기"
        aria-valuetext={`${find.km}킬로미터`}
        className="h-11 min-w-0 flex-1 cursor-pointer accent-ink"
      />
      <IconButton icon="plus" label="원 키우기" disabled={at >= RADII.length - 1} onClick={() => set(at + 1)} />
    </div>
  )
}
