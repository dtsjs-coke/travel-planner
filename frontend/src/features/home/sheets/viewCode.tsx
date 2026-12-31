/** `viewcode`(value 여행 id): 함께 가는 사람에게 줄 공유용 코드와 링크. */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createViewCode, deleteViewCode, getViewCode, rotateViewCode, updateViewCode, type ViewCode } from '../../../api/viewCode'
import { Button, TextButton } from '../../../components/ui/Button'
import { ConfirmSheet, Sheet } from '../../../components/ui/Sheet'
import { Loading } from '../../../components/ui/Status'
import { SwitchRow } from '../../../components/ui/Toggle'
import { useAuth } from '../../../context/AuthContext'
import { useNotify } from '../../../hooks/useNotify'
import { useSave } from '../../../hooks/useSave'
import type { SheetViewProps } from '../../shell/sheets'
import { useSheetTrip } from './common'

const seen = '코드나 링크를 받은 사람은 이 여행의 일정, 지도, 준비, 담은 곳과 예약번호를 볼 수 있어요.'
const OTHERS = '지금 보고 있는 사람도 더는 볼 수 없어요.'
/** "k7m2-p9xd"처럼 끊어 보인다 */
const dashed = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

export function ViewCodeSheet({ value }: SheetViewProps) {
  const tripId = Number(value)
  const result = useSheetTrip(tripId)
  const { canEdit } = useAuth()
  const { save, locked } = useSave({ readOnly: result.readOnly })
  const { say } = useNotify()
  const queryClient = useQueryClient()
  const [ask, setAsk] = useState<'rotate' | 'off' | null>(null)
  const [busy, setBusy] = useState(false)
  // 목록과 묶음의 키(`['trips']`) 밖에 두고, 닫으면 메모리에서도 버린다.
  const key = ['view-code', tripId]
  const query = useQuery({ queryKey: key, queryFn: () => getViewCode(tripId), enabled: canEdit, gcTime: 0, staleTime: 0 })
  const code = query.data?.code
  /** 코드를 만들기 전에 고른 것 */
  const [picked, setPicked] = useState(true)
  const [pickedEdit, setPickedEdit] = useState(false)
  const editable = code ? query.data?.allow_edit === true : pickedEdit
  const expenses = code ? (query.data?.show_expenses ?? true) : picked
  const url = `${window.location.origin}/trips/${tripId}#code=${code}`

  const run = async (work: () => Promise<ViewCode>) => {
    if (busy) return
    setBusy(true)
    const done = await save(work)
    setBusy(false)
    setAsk(null)
    if (done.ok) queryClient.setQueryData(key, done.value)
  }

  const options = (
    <div className="-mx-5 mt-3 divide-y divide-line border-y border-line">
      <SwitchRow
        title="지출 공개"
        sub={expenses ? '쓴 돈과 정산이 함께 보여요' : '지출 탭과 쓴 돈이 보이지 않아요'}
        checked={expenses}
        locked={locked || busy}
        onChange={(on) => (code ? void run(() => updateViewCode(tripId, { show_expenses: on })) : setPicked(on))}
      />
      <SwitchRow
        title="수정 허용"
        sub={editable ? `일정, 준비, 담은 곳${expenses ? ', 지출' : ''}을 추가·수정·삭제할 수 있어요` : '보기만 할 수 있어요'}
        checked={editable}
        locked={locked || busy}
        onChange={(on) => (code ? void run(() => updateViewCode(tripId, { allow_edit: on })) : setPickedEdit(on))}
      />
    </div>
  )

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say(done)
    } catch {
      say('복사하지 못했어요. 코드를 적어서 알려 주세요.')
    }
  }

  const share = async () => {
    if (!navigator.share) return copy(url, '링크를 복사했어요. 보낼 곳에 붙여 넣으세요.')
    try {
      await navigator.share({ title: result.data?.trip.name, url })
    } catch (err) {
      // 보내다가 그만둔 것은 말하지 않는다.
      if ((err as Error).name !== 'AbortError') await copy(url, '링크를 복사했어요. 보낼 곳에 붙여 넣으세요.')
    }
  }

  return (
    <>
      <Sheet title="공유용 코드" sub={result.data?.trip.name}>
        {!canEdit ? (
          <p>인터넷이 연결되면 볼 수 있어요.</p>
        ) : query.isError ? (
          <>
            <p>코드를 불러오지 못했어요.</p>
            <Button wide icon="refresh" className="mt-3" onClick={() => void query.refetch()}>다시 불러오기</Button>
          </>
        ) : !query.data ? (
          <Loading />
        ) : !code ? (
          <>
            <p className="break-keep">{seen}</p>
            {options}
            <Button variant="primary" wide className="mt-4" data-autofocus busy={busy} locked={locked} onClick={() => void run(() => createViewCode(tripId, picked, pickedEdit))}>
              공유용 코드 만들기
            </Button>
          </>
        ) : (
          <>
            <p className="py-2 text-center font-mono text-[34px] leading-tight font-bold tracking-wide select-all">{dashed(code)}</p>
            <div className="mt-2 grid gap-2">
              <Button variant="primary" wide icon="link" data-autofocus onClick={() => void share()}>링크 보내기</Button>
              <Button wide icon="copy" onClick={() => void copy(dashed(code), '코드를 복사했어요.')}>코드 복사</Button>
            </div>
            <p className="mt-3 text-14 break-keep text-ink-2">{seen} 설정을 바꾸면 기존 링크에도 적용돼요.</p>
            {options}
            <div className="flex flex-wrap justify-between gap-x-4 pt-1">
              <TextButton locked={locked} onClick={() => setAsk('rotate')}>새 코드로 바꾸기</TextButton>
              <TextButton danger locked={locked} onClick={() => setAsk('off')}>코드 끄기</TextButton>
            </div>
          </>
        )}
      </Sheet>
      {ask === 'rotate' && (
        <ConfirmSheet title="새 코드로 바꿀까요?" confirmLabel="바꾸기" busy={busy} locked={locked} onClose={() => setAsk(null)} onConfirm={() => void run(() => rotateViewCode(tripId))}>
          <p className="break-keep">{OTHERS} 새 링크를 다시 보내 주세요.</p>
        </ConfirmSheet>
      )}
      {ask === 'off' && (
        <ConfirmSheet
          title="공유용 코드를 끌까요?"
          confirmLabel="끄기"
          busy={busy}
          locked={locked}
          onClose={() => setAsk(null)}
          onConfirm={() =>
            void run(async () => {
              await deleteViewCode(tripId)
              return { code: null, created_at: null }
            })
          }
        >
          <p className="break-keep">{OTHERS}</p>
        </ConfirmSheet>
      )}
    </>
  )
}
