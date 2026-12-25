import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Chip, ChipRow } from '../../components/ui/Chip'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useSpeech } from '../../hooks/useSpeech'
import { PHRASE_CATEGORIES, PHRASE_LANGUAGES, getPhrases, type PhraseCategory } from '../../lib/tools/phrases'
import type { SheetViewProps } from '../shell/sheets'
import { BigText } from './BigText'
import { useToolTrip } from './useToolTrip'

export function TalkSheet({ value }: SheetViewProps) {
  const { country } = useToolTrip(value)
  const [picked, setLang] = useState<string | null>(null)
  const [category, setCategory] = useState<PhraseCategory>('greet')
  const [id, setId] = useState<string | null>(null)
  const big = useBackLayer('big')

  const code = picked ?? country?.phraseLang ?? 'en'
  const language = PHRASE_LANGUAGES.find((l) => l.code === code) ?? PHRASE_LANGUAGES[0]
  const phrases = getPhrases(language.code, category)
  const phrase = phrases.find((p) => p.id === id) ?? phrases[0]
  const speech = useSpeech(language.tts)
  const play = speech.supported && speech.available ? () => speech.play(phrase.text) : null

  return (
    <Sheet title="회화 카드" sub={language.name}>
      <ChipRow scroll label="언어">
        {PHRASE_LANGUAGES.map((l) => (
          <Chip key={l.code} kind="filter" pressed={l.code === language.code} onClick={() => setLang(l.code)}>
            {l.name}
          </Chip>
        ))}
      </ChipRow>
      {phrase && (
        <div className="mt-3 rounded-ctl border-[1.5px] border-ink px-4 py-5 text-center" aria-live="polite">
          <b lang={language.code} className="block text-28 leading-snug break-words">
            {phrase.text}
          </b>
          <p className="mt-2">{phrase.pronunciation}</p>
          <small className="block text-13 text-ink-2">{phrase.ko}</small>
          <div className="mt-4 flex gap-2 *:flex-1">
            {speech.supported && (
              <Button disabled={!speech.available} onClick={() => speech.play(phrase.text)}>
                듣기
              </Button>
            )}
            <Button variant="primary" onClick={() => big.open(phrase.id)}>
              크게 보기
            </Button>
          </div>
        </div>
      )}
      {speech.supported && !speech.available && <p className="mt-2 text-14 text-ink-2">이 기기에는 이 언어의 목소리가 없어요. 화면을 보여 주세요.</p>}
      <div className="mt-4">
        <ChipRow scroll label="상황">
          {PHRASE_CATEGORIES.map((c) => (
            <Chip key={c.id} kind="filter" pressed={c.id === category} onClick={() => setCategory(c.id)}>
              {c.label}
            </Chip>
          ))}
        </ChipRow>
      </div>
      <div className="mt-2">
        <ChipRow label="하고 싶은 말">
          {phrases.map((p) => (
            <Chip key={p.id} pressed={p.id === phrase?.id} onClick={() => setId(p.id)}>
              {p.ko}
            </Chip>
          ))}
        </ChipRow>
      </div>
      <p className="mt-4 text-13 text-ink-2">
        {language.note ? `${language.note} ` : ''}발음은 한글로 비슷하게 적은 것이라 실제와 다를 수 있어요.
      </p>
      {big.isOpen && phrase && <BigText text={phrase.text} say={phrase.pronunciation} meaning={phrase.ko} lang={language.code} onPlay={play} onClose={big.close} />}
    </Sheet>
  )
}
