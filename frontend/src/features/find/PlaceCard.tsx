/** 고른 곳의 카드(6.7의 4). */
import { useEffect, useRef } from 'react'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { getGoogleMapsLink } from '../../lib/googleMapsLink'
import { josa } from '../../lib/korean'
import { formatDistance } from '../../lib/travelCalc'
import { putDayValue } from '../plan/putday'
import { useTrip, useTripSave } from '../shell/tripContext'
import { distance, SPAN_TEXT, type Item } from './model'
import { useOpenReg } from './regDraft'
import { useDayOf, useKeep, type Find } from './useFind'

const isWeb = (url: string) => /^https?:\/\//i.test(url)

export function PlaceCard({ find, item, onClose, focus }: { find: Find; item: Item; onClose: () => void; focus: boolean }) {
  const { bundle } = useTrip()
  const { blocked, locked } = useTripSave()
  const putday = useBackLayer('putday')
  const openReg = useOpenReg()
  const { keep } = useKeep()
  const viewer = useViewer()
  const day = useDayOf()(item)
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus) box.current?.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true })
  }, [focus, item.key])

  const by = bundle.people.find((p) => p.id === item.saved?.added_by_id)?.name
  const about = [
    item.typeLabel && item.typeLabel !== item.kind.name ? `${item.kind.name}, ${item.typeLabel}` : item.kind.name,
    item.spanning
      ? SPAN_TEXT
      : item.lat !== null && item.lng !== null && find.circle
      ? `${find.label}에서 ${formatDistance(distance({ lat: item.lat, lng: item.lng }, find.circle))}`
      : item.lat === null ? '위치 없음' : '',
    by ? `${by}${josa(by, '이', '가')} 담음` : '',
  ].filter(Boolean).join(', ')
  const photos = getGoogleMapsLink({
    title: item.name,
    place_id: item.saved ? item.saved.place_id : item.key,
    address: item.saved ? item.saved.address : (item.found?.address ?? null),
  })

  const put = () => {
    if (blocked()) return
    putday.open(putDayValue(item.saved ? { savedId: item.saved.id } : { place: item.found! }))
  }

  return (
    <section ref={box} data-toast-avoid aria-label="고른 장소" className="px-5 pt-2.5 pb-3">
      <div className="flex items-start gap-3">
        <span className="mt-1">
          <PlaceMark icon={item.kind.icon} color={item.kind.color} size={36} saved={!!item.saved} />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="text-20 font-bold break-words">{item.name}</h2>
          <small className="block text-13 text-ink-2">{about}</small>
        </div>
        <button type="button" data-close aria-label="닫기" onClick={onClose} className="-mt-1 -mr-2.5 grid size-11 shrink-0 place-items-center rounded-ctl hover:bg-ground">
          <Icon name="close" />
        </button>
      </div>
      {item.saved?.memo && <p className="mt-2 text-15 break-words whitespace-pre-line">{item.saved.memo}</p>}
      {viewer && day >= 0 && <p className="mt-2 text-14 font-bold">{day + 1}일차에 있어요</p>}
      <div className={viewer ? 'hidden' : 'mt-3 grid grid-cols-2 gap-2'}>
        {item.saved ? (
          <Button icon="edit" locked={locked} className="px-2" onClick={() => !blocked() && openReg(item.saved!.id)}>고치기</Button>
        ) : (
          <Button icon="mark" locked={locked} className="px-2" onClick={() => void keep(item.found!, item.kind.key)}>담아 두기</Button>
        )}
        <Button variant={day >= 0 ? undefined : 'primary'} icon={day >= 0 ? 'check' : 'plus'} locked={locked} className="px-2" onClick={put}>
          {day >= 0 ? `${day + 1}일차에 있어요` : '일정에 넣기'}
        </Button>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4.5">
        {photos && <a className="inline-flex min-h-11 items-center text-14 font-bold underline underline-offset-4" href={photos} target="_blank" rel="noopener noreferrer">구글 지도에서 사진 보기</a>}
        {item.saved?.url && isWeb(item.saved.url) && (
          <a className="inline-flex min-h-11 items-center text-14 font-bold underline underline-offset-4" href={item.saved.url} target="_blank" rel="noopener noreferrer">저장한 링크 열기</a>
        )}
      </div>
    </section>
  )
}
