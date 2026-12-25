/** 9.1의 안쪽 화면 분기와 9.2의 위쪽 띠. 첫 화면과 여행 화면이 함께 쓴다. */
import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toApiError } from '../../api/client'
import { Button, TextButton } from '../../components/ui/Button'
import { buttonClass } from '../../components/ui/classes'
import { Banner, Loading, Problem } from '../../components/ui/Status'
import { useAuth } from '../../context/AuthContext'
import { useNotify } from '../../hooks/useNotify'
import type { CopyAwareResult } from '../../hooks/useTripBundle'
import { savedAtText } from '../../lib/dates'
import { paths } from './paths'

export function CopyGate<T>({ result, children }: { result: CopyAwareResult<T>; children: (data: T) => ReactNode }) {
  const { retry, isViewer } = useAuth()
  if (result.data !== undefined) return children(result.data)
  if (result.isLoading) return <Loading />

  const toList = (
    <Link to={paths.list} replace className={buttonClass()}>
      여행 목록 보기
    </Link>
  )
  if (result.error) {
    if (toApiError(result.error).status === 404) return <Problem title={isViewer ? '더는 볼 수 없는 여행이에요' : '지워진 여행이에요'} actions={toList} />
    return (
      <Problem
        title="여행을 불러오지 못했어요"
        actions={<Button variant="primary" icon="refresh" onClick={result.refetch}>다시 불러오기</Button>}
      >
        적어 둔 내용은 서버에 그대로 있어요.
      </Problem>
    )
  }
  return (
    <Problem
      title="이 기기에 저장해 둔 내용이 없어요"
      actions={
        <>
          <Button variant="primary" icon="refresh" onClick={retry}>다시 연결하기</Button>
          {toList}
        </>
      }
    >
      연결되면 볼 수 있어요.
    </Problem>
  )
}

export function CopyBanner<T>({ result }: { result: CopyAwareResult<T> }) {
  const { status, online, canEdit, isViewer, retry } = useAuth()
  const { say } = useNotify()
  const at = result.savedAt ? `${savedAtText(result.savedAt)}에 본 내용` : '전에 본 내용'

  let banner: ReactNode = null
  if (result.data !== undefined) {
    if (!online) {
      banner = <Banner tone="strong">인터넷이 끊겼어요. {at}이고, 보기만 할 수 있어요.</Banner>
    } else if (status === 'waking') {
      banner = <Banner busy>서버를 깨우는 중이에요. {at}을 먼저 보여 드려요.{!isViewer && ' 1분쯤 뒤에 고칠 수 있어요.'}</Banner>
    } else if (status === 'unreachable') {
      banner = (
        <Banner action={<TextButton onClick={retry}>다시 연결하기</TextButton>}>
          서버에 연결하지 못했어요. {at}이에요.
        </Banner>
      )
    } else if (status === 'authorized' && result.error) {
      banner = (
        <Banner action={<TextButton onClick={result.refetch}>다시 불러오기</TextButton>}>
          새 내용을 불러오지 못했어요. 방금 전에 본 내용이에요.
        </Banner>
      )
    }
  }

  // 띠가 떠 있다가 고칠 수 있게 되면 한 번 알린다.
  const locked = banner !== null && !canEdit
  const wasLocked = useRef(false)
  useEffect(() => {
    if (locked) wasLocked.current = true
    else if (canEdit && wasLocked.current) {
      wasLocked.current = false
      say('연결됐어요. 이제 고칠 수 있어요.')
    }
  }, [locked, canEdit, say])

  return banner
}
