import { SheetCloseContext } from '../../components/ui/overlay'
import { Sheet } from '../../components/ui/Sheet'
import { useAuth } from '../../context/AuthContext'
import { useTripOptional } from './tripContext'
import { useBackLayer, useLayers } from '../../hooks/useBackLayer'
import { SHEET_TITLES, type SheetName } from './sheetNames'
import { SHEETS } from './sheets'

const isSheet = (name: string): name is SheetName => Object.hasOwn(SHEET_TITLES, name)

/** 동행은 일정의 상세 보기만 연다. 편집·추가용 시트는 방문 기록에 남아 있어도 열지 않는다. */
const VIEW_SHEETS: ReadonlySet<SheetName> = new Set(['settings', 'menu', 'stop', 'memo', 'leg', 'tools', 'fx', 'unit', 'talk', 'sos', 'weather'])
const SHARED_SHEETS: ReadonlySet<SheetName> = new Set(['archive', 'stopedit', 'stopfix', 'add', 'putday', 'legedit', 'memoedit', 'reg', 'note', 'tips', 'task'])

function Entry({ name, value }: { name: SheetName; value?: string }) {
  const { close } = useBackLayer(name)
  const View = SHEETS[name]
  return (
    <SheetCloseContext value={close}>
      {View ? (
        <View value={value} close={close} />
      ) : (
        <Sheet title={SHEET_TITLES[name]}>
          <p className="text-ink-2">아직 만들고 있어요.</p>
        </Sheet>
      )}
    </SheetCloseContext>
  )
}

/** 뒤로 가기 층에 있는 시트를 쌓인 차례로 그린다. 화면마다 한 번 둔다. */
export function SheetHost() {
  const layers = useLayers()
  const { role, isViewer } = useAuth()
  const trip = useTripOptional()
  const allowed = (name: SheetName) => {
    if (role === 'edit') return true
    if (name === 'settings' && !isViewer) return false
    if (VIEW_SHEETS.has(name)) return true
    if (!trip || isViewer) return false
    return SHARED_SHEETS.has(name) || (!trip.bundle.expenses_hidden && (name === 'spend' || name === 'linkexpense'))
  }
  // 위치를 찍는 동안에는 시트를 그리지 않는다(13.4). 적던 값은 `useTripState`에 둔다.
  if (layers.some((l) => l.name === 'pick')) return null
  return layers.map((l, i) => (isSheet(l.name) && allowed(l.name) ? <Entry key={`${i}:${l.name}:${l.value ?? ''}`} name={l.name} value={l.value} /> : null))
}
