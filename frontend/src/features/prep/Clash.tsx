/** 그사이 같은 칸이 바뀌었을 때 고르는 상자 */
import { Button } from '../../components/ui/Button'

export function Clash({ name, rows, onMine, onTheirs }: {
  name: string
  rows: { label: string; value: string }[]
  onMine: () => void
  onTheirs: () => void
}) {
  return (
    <div role="alert" ref={(el) => el?.scrollIntoView({ block: 'nearest' })} className="mt-4 rounded-ctl border-[1.5px] border-ink p-3">
      <p className="font-bold">그사이 "{name}" 내용이 바뀌었어요</p>
      <ul className="mt-1 text-14">
        {rows.map((r) => (
          <li key={r.label} className="break-words">
            {r.label}: {r.value || '(비움)'}
          </li>
        ))}
      </ul>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button className="px-2 text-14" onClick={onTheirs}>바뀐 내용 쓰기</Button>
        <Button variant="primary" className="px-2 text-14" onClick={onMine}>내 내용으로 저장</Button>
      </div>
    </div>
  )
}
