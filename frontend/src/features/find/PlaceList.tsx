/** 목록 보기(6.7의 5): 찾은 곳과 담은 곳 전환, 종류별 묶음, 가까운 순서. */
import { Button } from '../../components/ui/Button'
import { Chip, Segmented } from '../../components/ui/Chip'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { Empty } from '../../components/ui/Row'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { formatDistance } from '../../lib/travelCalc'
import type { NearbyKey } from '../../types/models'
import { putDayValue } from '../plan/putday'
import { useTrip, useTripSave } from '../shell/tripContext'
import { distance, SPAN_TEXT, type Item } from './model'
import { Truncated } from './Status'
import { useDayOf, useKeep, type Find } from './useFind'

export function PlaceList({ find, onSelect }: { find: Find; onSelect: (key: string) => void }) {
  const { bundle } = useTrip()
  const { blocked, locked } = useTripSave()
  const putday = useBackLayer('putday')
  const { keep } = useKeep()
  const viewer = useViewer()
  const dayOf = useDayOf()

  const near = (i: Item) => (find.circle && i.lat !== null && i.lng !== null ? distance({ lat: i.lat, lng: i.lng }, find.circle) : null)
  // 인기순은 담은 곳(rank 0)을 앞에 두고 서버가 준 차례. 담은 곳만 볼 때는 담은 차례.
  const order =
    find.sort === 'near'
      ? (a: Item, b: Item) => (near(a) ?? 1e9) - (near(b) ?? 1e9)
      : (a: Item, b: Item) => a.rank - b.rank || Number(!!b.saved) - Number(!!a.saved)
  const groups = find.kinds
    .map((kind) => ({ kind, list: find.listed.filter((i) => i.kind.id === kind.id).sort(order) }))
    .filter((g) => g.list.length)

  return (
    <div>
      {!viewer && !bundle.shared_edit && (
      <Segmented
        label="목록에 보일 것"
        className="mx-5 mt-0.5 mb-2"
        value={find.savedOnly ? 'saved' : 'found'}
        onChange={(v) => find.patch({ savedOnly: v === 'saved' })}
        options={[{ value: 'found', label: '찾은 곳' }, { value: 'saved', label: `담은 곳 ${bundle.saved_places.length}` }]}
      />
      )}
      <div role="group" aria-label="목록 순서" className="flex items-center justify-end gap-2 px-5 pb-2">
        {([['popular', find.savedOnly ? '담은 순' : '인기순'], ['near', '가까운 순']] as const).map(([value, label]) => (
          <Chip key={value} kind="filter" pressed={find.sort === value} onClick={() => find.patch({ sort: value })}>
            {label}
          </Chip>
        ))}
      </div>
      {groups.map(({ kind, list }) => (
        <section key={kind.id} aria-label={kind.name}>
          <h3 className="sticky top-0 z-1 flex items-center gap-2 bg-ground px-5 pt-2.5 pb-2 text-15 font-bold">
            <PlaceMark icon={kind.icon} color={kind.color} size={24} />
            {kind.name}
            <small className="text-13 font-normal text-ink-2">{list.length}곳</small>
          </h3>
          {kind.key === 'market' && !find.savedOnly && <p className="px-5 pt-2 text-13 text-ink-2">시장으로 등록된 가게가 섞여 있을 수 있어요. 보고 골라 담아 주세요.</p>}
          <ul className="divide-y divide-line">
            {list.map((item) => {
              const day = dayOf(item)
              const meters = near(item)
              const sub = [item.typeLabel, item.lat === null ? '위치 없음' : item.spanning ? SPAN_TEXT : meters !== null ? formatDistance(meters) : '', day >= 0 ? `${day + 1}일차에 있음` : '', item.saved?.memo]
                .filter(Boolean)
                .join(', ')
              return (
                <li key={item.key} className="flex items-center pr-3">
                  <button type="button" onClick={() => onSelect(item.key)} className="min-h-14.5 min-w-0 flex-1 py-2 pr-1 pl-5 text-left hover:bg-ground focus-visible:-outline-offset-3">
                    <b className="block break-words">{item.name}</b>
                    {sub && <small className="line-clamp-2 text-13 text-ink-2">{sub}</small>}
                  </button>
                  <Button
                    locked={locked}
                    className="min-w-16 shrink-0 px-2.5 text-14"
                    aria-label={item.saved ? `${item.name} 일정에 넣기` : `${item.name} 담기`}
                    onClick={() => {
                      if (!item.saved) return void keep(item.found!, item.kind.key)
                      if (!blocked()) putday.open(putDayValue({ savedId: item.saved.id }))
                    }}
                  >
                    {item.saved ? (day >= 0 ? '또 넣기' : '넣기') : '담기'}
                  </Button>
                </li>
              )
            })}
          </ul>
          {!find.savedOnly && <Truncated find={find} kindKey={kind.key as NearbyKey} name={kind.name} />}
        </section>
      ))}
      {!groups.length &&
        (find.savedOnly ? (
          <Empty title="담은 곳이 없어요">{!viewer && '마음에 드는 곳을 담아 두면 여기에 모여요.'}</Empty>
        ) : (
          <Empty title="보여 줄 곳이 없어요">위에서 종류를 켜 보세요.</Empty>
        ))}
      <p className="px-5 py-3 text-13 text-ink-2">명소 정보: Google Maps</p>
    </div>
  )
}
