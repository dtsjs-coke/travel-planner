/**
 * 주변 찾기의 지도 밖 부분: 휴대폰은 지도 아래, PC는 왼쪽 440.
 * 휴대폰에서 층 `find-list`가 열리면 지도가 가려지고 이 칸이 화면을 다 쓴다.
 */
import { useEffect } from 'react'
import { TextButton } from '../../components/ui/Button'
import { cx } from '../../components/ui/cx'
import { Dock } from '../../components/ui/Layout'
import { useAuth } from '../../context/AuthContext'
import { useBackLayer, useLayers, useSwapLayer } from '../../hooks/useBackLayer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { cut } from '../../lib/korean'
import { useTripSave } from '../shell/tripContext'
import { KindBar } from './KindBar'
import { inside, isNearbyKind } from './model'
import { PlaceCard } from './PlaceCard'
import { PlaceList } from './PlaceList'
import { RadiusBar } from './RadiusBar'
import { useOpenReg } from './regDraft'
import { RegionField } from './RegionField'
import { Status, Truncated } from './Status'
import { useAutoFind } from './useAutoFind'
import { useFind, useSelected, type Find } from './useFind'
import type { NearbyKey } from '../../types/models'

export function FindPanel() {
  const desktop = useIsDesktop()
  const find = useFind()
  const list = useBackLayer('find-list')
  const { item: selected, layer } = useSelected(find)
  const swap = useSwapLayer()
  const top = useLayers().at(-1)?.name
  const openReg = useOpenReg()
  const { blocked, locked } = useTripSave()
  const viewer = useAuth().role === 'view'
  /** 종류 단추와 목록은 지역을 정한 뒤에. 동행은 담은 곳만 보므로 늘 */
  const ready = !!find.circle || viewer
  useAutoFind(find)

  // 고른 곳이 지워졌으면 층도 거둔다. 시트가 위에 있으면 시트가 닫힌 뒤에.
  const lost = layer.isOpen && !selected && top === 'find-place'
  const { close } = layer
  useEffect(() => {
    if (lost) close()
  }, [lost, close])

  const listOpen = !desktop && list.isOpen
  const select = (key: string) => (listOpen ? swap('find-place', key) : layer.open(key))
  const card = selected && <PlaceCard find={find} item={selected} onClose={layer.close} focus={!desktop} />
  // 종류를 하나만 켜면 잘림 안내와 그 종류 다시 찾기를 여기에도 보인다.
  // 담은 곳이 없는 기타, 직접 만든 종류는 켜져 있어도 셈에 넣지 않는다.
  const on = find.kinds.filter((k) => !find.off.includes(k.id) && (isNearbyKind(k) || find.items.some((i) => i.kind.id === k.id)))
  const single = on.length === 1 && !find.savedOnly ? <Truncated find={find} kindKey={on[0].key as NearbyKey} name={on[0].name} /> : null
  const dock = !useAuth().isViewer && (
    <div className="shrink-0 tiny:hidden">
      <Dock compact label={viewer ? '담은 곳 추가' : '안 나온 곳 직접 등록'} locked={locked} onClick={() => !blocked() && openReg()} />
    </div>
  )

  if (desktop) {
    return (
      <section aria-label="주변 찾기" className="flex min-h-0 flex-1 flex-col">
        {!viewer && (
          <div className="shrink-0 px-5 pt-3.5 pb-2">
            <RegionField />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {card ?? (
            <>
              {find.circle && <RadiusBar find={find} className="mx-5 rounded-ctl border-[1.5px] border-field pl-3" />}
              <Title find={find} />
              {!viewer && <Status find={find} />}
              {ready && <KindBar find={find} />}
              {single}
            </>
          )}
          {ready && <PlaceList find={find} onSelect={select} />}
        </div>
        {dock}
      </section>
    )
  }

  if (listOpen) {
    return (
      <section aria-label="주변 찾기" className="flex min-h-0 flex-1 flex-col">
        {!viewer && (
          <div className="shrink-0 px-2.5 pb-1">
            <RegionField />
          </div>
        )}
        <Title find={find} toggle={<ListToggle open onClick={list.close} />} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {!viewer && <Status find={find} />}
          <KindBar find={find} scroll />
          <PlaceList find={find} onSelect={select} />
        </div>
        {dock}
      </section>
    )
  }

  if (card) {
    return (
      <section aria-label="주변 찾기" className="min-h-0 overflow-y-auto border-t-[1.5px] border-ink">
        {card}
      </section>
    )
  }

  return (
    <section aria-label="주변 찾기" className="flex min-h-0 flex-col">
      {find.circle && <RadiusBar find={find} className="border-t-[1.5px] border-ink pr-2 pl-5" />}
      <Title find={find} toggle={ready && <ListToggle onClick={() => list.open()} />} />
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {!viewer && <Status find={find} />}
        {ready && <KindBar find={find} />}
        {single}
      </div>
      {dock}
    </section>
  )
}

function ListToggle({ open, onClick }: { open?: boolean; onClick: () => void }) {
  return (
    <TextButton aria-expanded={!!open} icon={open ? 'down' : 'up'} onClick={onClick} className="shrink-0">
      {open ? '지도 보기' : '목록 보기'}
    </TextButton>
  )
}

function Title({ find, toggle }: { find: Find; toggle?: React.ReactNode }) {
  const { circle } = find
  const count = find.savedOnly ? find.listed.length : find.listed.filter((i) => i.spanning || inside(i, circle)).length
  const viewer = useAuth().role === 'view'
  const text = !circle && !viewer
    ? '먼저 지역을 골라 주세요'
    : find.busy
      ? '찾고 있어요'
      : find.savedOnly
        ? `담은 곳 ${count}곳`
        : `${cut(find.label, 10)} ${find.km}km 안 ${count}곳`
  return (
    <div className={cx('flex min-h-11 shrink-0 items-center gap-2 pr-3 pl-5', !toggle && 'py-1')}>
      <p aria-live="polite" className="min-w-0 flex-1 font-bold">
        {text}
        {find.widened && !find.busy && find.canSearch && <small className="block text-13 font-normal text-ink-2">원이 넓어졌어요. 새로 찾으면 더 나와요.</small>}
      </p>
      {toggle}
    </div>
  )
}
