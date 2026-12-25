import { SheetCloseContext } from '../../components/ui/overlay'
import { Sheet } from '../../components/ui/Sheet'
import { useViewer } from '../../context/AuthContext'
import { useBackLayer, useLayers } from '../../hooks/useBackLayer'
import { SHEET_TITLES, type SheetName } from './sheetNames'
import { SHEETS } from './sheets'

const isSheet = (name: string): name is SheetName => Object.hasOwn(SHEET_TITLES, name)

/** 동행에게 열리는 시트. 새 시트는 여기 넣지 않으면 보기용에서 열리지 않는다(`stop`, `settings`, `menu`는 안에서 고치는 것을 뺀다). */
const VIEW_SHEETS: ReadonlySet<SheetName> = new Set(['settings', 'menu', 'stop', 'tools', 'fx', 'unit', 'talk', 'sos', 'weather'])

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
  const viewer = useViewer()
  // 위치를 찍는 동안에는 시트를 그리지 않는다(13.4). 적던 값은 `useTripState`에 둔다.
  if (layers.some((l) => l.name === 'pick')) return null
  return layers.map((l, i) => (isSheet(l.name) && (!viewer || VIEW_SHEETS.has(l.name)) ? <Entry key={`${i}:${l.name}:${l.value ?? ''}`} name={l.name} value={l.value} /> : null))
}
