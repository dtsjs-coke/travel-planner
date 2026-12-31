import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { IconButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Icon } from '../../components/ui/Icon'
import { useAuth, useViewer } from '../../context/AuthContext'
import { useBackLayer, useLayers } from '../../hooks/useBackLayer'
import { rangeText } from '../../lib/dates'
import type { IconName } from '../../lib/marks'
import { paths } from './paths'
import { useTrip, type TripTab } from './tripContext'

export function TripHeader() {
  const { tripId, bundle } = useTrip()
  const layers = useLayers()
  const state = useLocation().state as { fromList?: boolean } | null
  const navigate = useNavigate()
  const menu = useBackLayer('menu')
  const title = useRef<HTMLHeadingElement>(null)
  const viewer = useViewer()
  // 화면이 바뀌면 초점을 본문 머리로 옮긴다.
  useEffect(() => title.current?.focus({ preventScroll: true }), [])

  const back = () => {
    if (layers.length > 0 || state?.fromList) void navigate(-1)
    else void navigate(paths.list, { replace: true })
  }
  return (
    <header className="flex shrink-0 items-center gap-1 py-1.5 pr-2 pl-1.5 md:col-start-1 md:row-start-1 md:border-b md:border-line md:pl-3">
      <IconButton icon="back" label="뒤로" onClick={back} />
      <div className="min-w-0 flex-1">
        <h1 ref={title} tabIndex={-1} className="line-clamp-2 text-18 font-bold outline-none!">{bundle.trip.name}</h1>
        <p className="text-13 text-ink-2">{rangeText(bundle.trip.start_date, bundle.trip.end_date)}</p>
        {viewer && <p className="text-13 font-bold">보기만 할 수 있어요</p>}
        {bundle.shared_edit && !viewer && <p className="text-13 font-bold">공유받은 여행 · 수정 가능</p>}
      </div>
      <IconButton icon="more" label="여행 더보기" onClick={() => menu.open(String(tripId))} />
    </header>
  )
}

/** 아래 탭(PC는 머리 오른쪽) */
export function TripTabs({ unseen }: { unseen: number }) {
  const { tab, setTab, bundle } = useTrip()
  const viewer = useAuth().role === 'view'
  const items: { value: TripTab; icon: IconName; label: string; on: boolean }[] = [
    { value: 'plan', icon: 'route', label: '일정', on: tab === 'plan' },
    { value: 'find', icon: 'map', label: viewer ? '담은 곳' : '주변 찾기', on: tab === 'find' },
    { value: 'prep', icon: 'prep', label: '준비', on: tab === 'prep' },
    ...(bundle.expenses_hidden ? [] : [{ value: 'spend' as const, icon: 'receipt' as const, label: '지출', on: tab === 'spend' }]),
  ]
  return (
    <nav aria-label="여행 메뉴" className="grid shrink-0 auto-cols-fr grid-flow-col border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:col-start-2 md:row-start-1 md:flex md:gap-1 md:border-t-0 md:border-b md:px-5">
      {items.map((item) => (
        <button
          key={item.icon}
          type="button"
          aria-current={item.on ? 'page' : undefined}
          onClick={() => !item.on && setTab(item.value)}
          className={cx(
            'relative flex min-h-15 flex-col items-center justify-center gap-0.5 text-13 focus-visible:-outline-offset-3 md:min-h-[67px] md:flex-row md:gap-2 md:px-4.5 md:text-16',
            item.on
              ? 'font-bold text-ink before:absolute before:inset-x-[22%] before:-top-px before:h-1 before:bg-ink md:before:inset-x-3 md:before:top-auto md:before:-bottom-px'
              : 'text-ink-2',
          )}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
          {item.value === 'prep' && unseen > 0 && (
            <em className="absolute top-[7px] left-[calc(50%+9px)] h-4.5 min-w-4.5 rounded-full bg-ink px-[5px] text-center text-13 leading-4.5 font-bold text-white not-italic shadow-[0_0_0_2px_var(--color-paper)] md:static md:shadow-none">
              {unseen}
              <span className="sr-only">개의 새 소식</span>
            </em>
          )}
        </button>
      ))}
    </nav>
  )
}
