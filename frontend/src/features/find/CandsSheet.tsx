/** `cands`: 링크에 위치가 없을 때 이름으로 찾은 후보(최대 5곳)에서 고른다. */
import { PlaceMark } from '../../components/ui/PlaceMark'
import { Row, Rows } from '../../components/ui/Row'
import { Sheet } from '../../components/ui/Sheet'
import { cut, ro } from '../../lib/korean'
import { formatDistance } from '../../lib/travelCalc'
import type { NearbyPlace } from '../../types/models'
import type { SheetViewProps } from '../shell/sheets'
import { useTrip } from '../shell/tripContext'
import { distance, otherKind, placeKinds } from './model'
import { useRegDraft } from './regDraft'
import { useFind } from './useFind'

export function CandsSheet({ close }: SheetViewProps) {
  const { bundle } = useTrip()
  const { circle, label } = useFind()
  const [draft, setDraft] = useRegDraft()
  const other = otherKind(placeKinds(bundle.choices))
  const list = draft?.candidates.slice(0, 5) ?? []

  const choose = (p: NearbyPlace) => {
    setDraft((d) => d && { ...d, name: p.name, settled: p.name, placeId: p.place_id, address: p.address, typeLabel: p.type_label, region: p.region, lat: p.lat, lng: p.lng, locSay: `${cut(p.name)}의 위치예요`, picked: false, say: '' })
    close()
  }
  const none = () => {
    setDraft((d) => d && { ...d, candidates: [], say: '이름을 확인하고, 지도에서 위치를 찍어 주세요.' })
    close()
  }

  return (
    <Sheet title="어느 곳인가요?" sub={draft?.name ? `링크에 위치가 없어서 "${cut(draft.name, 20)}"${ro(draft.name)} 찾아봤어요.` : '링크에 위치가 없어서 찾아봤어요.'}>
      <Rows className="-mx-5">
        {list.map((p, i) => (
          <Row
            key={p.place_id}
            data-autofocus={i === 0 || undefined}
            icon={<PlaceMark icon={other.icon} color={other.color} size={30} />}
            title={p.name}
            sub={[p.type_label, circle ? `${label}에서 ${formatDistance(distance(p, circle))}` : p.address].filter(Boolean).join(', ')}
            onClick={() => choose(p)}
          />
        ))}
        <Row icon="map" title="여기에 없어요" sub="지도에서 직접 찍을게요" onClick={none} />
      </Rows>
    </Sheet>
  )
}
