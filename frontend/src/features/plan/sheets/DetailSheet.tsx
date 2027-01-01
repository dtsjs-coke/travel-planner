import { Button } from '../../../components/ui/Button'
import { Sheet, type SheetProps } from '../../../components/ui/Sheet'
import { useViewer } from '../../../context/AuthContext'
import { useSwapLayer } from '../../../hooks/useBackLayer'
import { memoParts } from '../../../lib/memoLinks'
import { useTripSave } from '../../shell/tripContext'

type Props = Pick<SheetProps, 'title' | 'sub' | 'children'> & {
  editor: 'stopedit' | 'legedit' | 'memoedit'
  value: string
  readOnly?: boolean
}

/** 수정으로 바꿔도 닫기와 저장은 원래 일정 줄로 돌아간다. */
export function DetailSheet({ editor, value, readOnly, ...props }: Props) {
  const viewer = useViewer()
  const { locked, blocked } = useTripSave()
  const swap = useSwapLayer()
  return (
    <Sheet
      {...props}
      footer={!viewer && !readOnly && (
        <Button variant="primary" icon="edit" locked={locked} onClick={() => !blocked() && swap(editor, value)}>
          수정
        </Button>
      )}
    />
  )
}

export function MemoText({ text }: { text: string }) {
  return (
    <p className="wrap-anywhere whitespace-pre-wrap">
      {memoParts(text).map((part, i) => part.href ? (
        <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline underline-offset-2">
          {part.text}
        </a>
      ) : part.text)}
    </p>
  )
}
