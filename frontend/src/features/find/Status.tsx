/** 찾기의 상태 한 줄(9.7). */
import type { ReactNode } from 'react'
import { Button, Spinner } from '../../components/ui/Button'
import { josa } from '../../lib/korean'
import type { NearbyKey } from '../../types/models'
import { covers, shown } from './model'
import type { Find } from './useFind'

function Say({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="mx-5 mb-2 flex shrink-0 items-center gap-2 rounded-ctl bg-ground px-3 py-2 text-14 leading-snug">
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  )
}

const retry = (label: string, onClick: () => void, primary?: boolean) => (
  <Button variant={primary ? 'primary' : undefined} className="shrink-0 px-3 text-14" onClick={onClick}>{label}</Button>
)

export function Status({ find }: { find: Find }) {
  const { circle } = find
  if (find.busy)
    return (
      <Say>
        <span className="flex items-center gap-2"><Spinner />원 안의 명소를 종류별로 찾고 있어요.</span>
      </Say>
    )
  if (!find.canEdit) return <Say>지금은 새로 찾을 수 없어요. 담아 둔 곳은 볼 수 있어요.</Say>
  if (find.limited)
    return (
      <Say>
        <b>오늘 찾기 횟수를 다 썼어요.</b> 내일 0시부터 다시 찾을 수 있어요. 직접 등록은 지금도 돼요.
      </Say>
    )
  if (!circle) return null
  if (find.error)
    return (
      <Say action={retry('다시 찾기', () => void find.search(circle))}>
        {find.error === 'failed' ? (
          <>
            <b>명소를 불러오지 못했어요.</b> 잠시 뒤에 다시 찾아 주세요.
          </>
        ) : (
          find.errorText
        )}
      </Say>
    )
  if (find.failed.length) {
    const names = find.failed.map((key) => find.kinds.find((k) => k.key === key)?.name ?? key)
    return (
      <Say action={retry('다시 찾기', () => void find.search(circle, find.failed))}>
        {names.join(', ')}
        {josa(names.at(-1)!, '은', '는')} 불러오지 못했어요.
      </Say>
    )
  }
  if (!find.searched) return <Say action={retry('명소 찾기', () => void find.search(circle), true)}>아직 찾지 않았어요.</Say>
  if (!find.widened && !find.savedOnly && !Object.values(find.results).some((run) => run.places.some((p) => shown(run, p, circle))))
    return <Say>이 원 안에서는 찾은 곳이 없어요. 원을 키우거나 다른 지역을 찾아보세요.</Say>
  return null
}

/** 20곳에서 잘린 종류: 원을 줄였으면 그 종류만 다시 찾을 수 있다. */
export function Truncated({ find, kindKey, name }: { find: Find; kindKey: NearbyKey; name: string }) {
  const run = find.results[kindKey]
  const { circle } = find
  if (!run?.truncated || !circle) return null
  const again = circle.km < run.circle.km && covers(run.circle, circle)
  return (
    <div className="flex items-center justify-between gap-2.5 px-5 pt-2 pb-3 text-13 text-ink-2">
      <span>
        인기 있는 20곳만 보여요. {again ? '원이 작아져서 다시 찾으면 더 나와요.' : '원을 줄이면 더 자세히 찾을 수 있어요.'}
      </span>
      {again && find.canSearch && !find.busy && (
        <Button className="shrink-0 px-3 text-14 text-ink" onClick={() => void find.search(circle, [kindKey])}>{name}만 다시 찾기</Button>
      )}
    </div>
  )
}
