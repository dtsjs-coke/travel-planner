/** AI 번역. 요금이 나오므로 단추를 눌렀을 때만 부른다. */
import { useState } from 'react'
import axios from 'axios'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { translate } from '../../api/aiTranslate'
import { Button, TextButton } from '../../components/ui/Button'
import { Label, TextAreaField } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { Empty } from '../../components/ui/Row'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { useSpeech } from '../../hooks/useSpeech'
import { extractErrorMessage } from '../../lib/errors'
import { TRANSLATE_LANGUAGES, languageName, ttsLang } from '../../lib/tools/translateLanguages'
import { settingsKey, useSettings } from '../home/queries'
import type { SheetViewProps } from '../shell/sheets'
import { BigText } from './BigText'
import { useToolTrip } from './useToolTrip'

const MAX = 500

export function TranslateSheet({ value }: SheetViewProps) {
  const enabled = useSettings().data?.ai_translate_enabled
  const { country } = useToolTrip(value)
  const queryClient = useQueryClient()
  const { say } = useNotify()
  const settings = useBackLayer('settings')
  const big = useBackLayer('big')
  const [text, setText] = useState('')
  const [source, setSource] = useState('auto')
  const [picked, setTarget] = useState<string | null>(null)
  const target = picked ?? country?.translateLang ?? 'en'

  const run = useMutation({
    mutationFn: () => translate({ text: text.trim(), source, target }),
    onError: (err) => {
      // 다른 기기에서 껐다
      if (axios.isAxiosError(err) && err.response?.status === 403) void queryClient.invalidateQueries({ queryKey: settingsKey })
    },
  })
  const result = run.data
  const speech = useSpeech(ttsLang(result?.target ?? target))
  const play = result && speech.supported && speech.available ? () => speech.play(result.translated_text) : null
  const same = source === target
  const ready = text.trim().length > 0 && !same && !run.isPending

  if (!enabled) {
    return (
      <Sheet title="AI 번역">
        <Empty title="AI 번역은 꺼져 있어요" action={<Button onClick={() => settings.open()}>설정 열기</Button>}>
          번역할 때마다 요금이 나와서 처음에는 꺼 두었어요. 간단한 말은 회화 카드를 먼저 보세요.
        </Empty>
      </Sheet>
    )
  }

  const select = (label: string, id: string, current: string, set: (code: string) => void, auto?: boolean) => (
    <div className="min-w-0 flex-1">
      <Label htmlFor={id} className="mt-0">{label}</Label>
      <select id={id} className={inputClass} value={current} onChange={(e) => set(e.target.value)}>
        {auto && <option value="auto">자동 감지</option>}
        {TRANSLATE_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  )

  const copy = async (words: string) => {
    try {
      await navigator.clipboard.writeText(words)
      say('번역한 글을 복사했어요.')
    } catch {
      say('복사하지 못했어요. 길게 눌러 복사해 주세요.')
    }
  }

  return (
    <Sheet
      title="AI 번역"
      sub="누를 때마다 요금이 조금씩 나와요(하루 200번까지)"
      onSubmit={() => ready && run.mutate()}
      dirty={text !== ''}
      footer={
        <Button type="submit" variant="primary" busy={run.isPending} disabled={!ready}>
          {run.isPending ? '번역하는 중' : '번역'}
        </Button>
      }
    >
      <div className="flex items-end gap-2">
        {select('원래 말', 'tr-from', source, setSource, true)}
        {select('바꿀 말', 'tr-to', target, setTarget)}
      </div>
      {source !== 'auto' && (
        <TextButton
          onClick={() => {
            setSource(target)
            setTarget(source)
          }}
        >
          언어 맞바꾸기
        </TextButton>
      )}
      <div className="mt-4">
        <TextAreaField label="번역할 내용" hint={`${text.length} / ${MAX}${run.isPending ? '. 1분까지 걸릴 수 있어요.' : ''}`} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {same && <p className="mt-2 text-14 text-ink-2">두 언어가 같아요.</p>}

      {run.isError && (
        <p role="alert" className="mt-4 text-14 font-bold text-red">
          {extractErrorMessage(run.error, '번역하지 못했어요. 잠시 뒤에 다시 해 주세요.')}
        </p>
      )}
      {result && !run.isPending && (
        <div className="mt-4 rounded-ctl border-[1.5px] border-ink px-4 py-4" aria-live="polite">
          {result.source === 'auto' && result.detected_source !== 'unknown' && <p className="text-13 text-ink-2">{languageName(result.detected_source)}를 알아봤어요</p>}
          <p lang={result.target} className="text-22 font-bold break-words whitespace-pre-wrap">
            {result.translated_text}
          </p>
          {result.pronunciation_ko && <p className="mt-1">{result.pronunciation_ko}</p>}
          {result.romanization && <p className="text-14 text-ink-2">{result.romanization}</p>}
          <div className="mt-3 flex flex-wrap gap-2 *:flex-1">
            <Button onClick={() => void copy(result.translated_text)}>복사</Button>
            {play && <Button onClick={play}>듣기</Button>}
            <Button onClick={() => big.open('translate')}>크게 보기</Button>
          </div>
        </div>
      )}
      {big.isOpen && result && <BigText text={result.translated_text} say={result.pronunciation_ko ?? result.romanization} lang={result.target} onPlay={play} onClose={big.close} />}
    </Sheet>
  )
}
