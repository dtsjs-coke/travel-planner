/** 상대에게 화면을 보여 주는 가득 찬 큰 글씨. 뒤로 가기로 닫힌다. */
import { Button } from '../../components/ui/Button'
import { Sheet } from '../../components/ui/Sheet'

export function BigText({ text, say, meaning, lang, onPlay, onClose }: {
  text: string
  say?: string | null
  meaning?: string
  lang: string
  onPlay?: (() => void) | null
  onClose: () => void
}) {
  return (
    <Sheet full title="보여 주기" onClose={onClose} footer={onPlay ? <Button onClick={onPlay}>듣기</Button> : undefined}>
      <div className="py-8 text-center">
        <p lang={lang} className="text-[44px] leading-snug font-bold break-words whitespace-pre-wrap">
          {text}
        </p>
        {say && <p className="mt-6 text-22 text-ink-2">{say}</p>}
        {meaning && <p className="mt-3 text-14 text-ink-2">{meaning}</p>}
      </div>
    </Sheet>
  )
}
