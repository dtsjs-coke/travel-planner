import { Row, Rows } from '../../components/ui/Row'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { useSettings } from '../home/queries'
import type { SheetViewProps } from '../shell/sheets'

export function ToolsSheet({ value }: SheetViewProps) {
  const { say } = useNotify()
  const ai = useSettings().data?.ai_translate_enabled ?? false
  const fx = useBackLayer('fx')
  const talk = useBackLayer('talk')
  const sos = useBackLayer('sos')
  const unit = useBackLayer('unit')
  const weather = useBackLayer('weather')
  const translate = useBackLayer('translate')

  return (
    <Sheet title="여행 도구">
      <Rows className="-mx-5">
        <Row icon="refresh" title="환율 계산" onClick={() => fx.open(value)} />
        <Row icon="reply" title="회화 카드" sub="크게 띄워서 보여 줘요" onClick={() => talk.open(value)} />
        <Row icon="warn" title="긴급 연락처" sub="경찰, 구급, 영사콜센터" onClick={() => sos.open(value)} />
        <Row icon="sort" title="단위 바꾸기" sub="온도, 길이, 무게, 신발과 옷" onClick={() => unit.open(value)} />
        <Row icon="cal" title="날씨와 시차" onClick={() => weather.open(value)} />
        <Row
          icon="ai"
          title="AI 번역"
          sub={ai ? '번역할 때마다 요금이 조금씩 나와요' : '설정에서 켜면 쓸 수 있어요'}
          locked={!ai}
          onClick={() => (ai ? translate.open(value) : say('설정에서 AI 번역을 켜면 쓸 수 있어요.'))}
        />
      </Rows>
    </Sheet>
  )
}
