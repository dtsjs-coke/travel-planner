/**
 * 모든 저장이 지나는 곳(명세 13.2). 잠금 까닭, 저장 실패 알림, 다시 불러오기를 한 곳에서 한다.
 * 여행 화면 안에서는 `useTripSave()`(features/shell/tripContext)를 쓰면 `readOnly`를 안 넘겨도 된다.
 */
import { useQueryClient } from '@tanstack/react-query'
import { outcomeUnknown, toApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { messageForError } from '../lib/errorMessages'
import { lockReason } from '../lib/lockReason'
import { useNotify } from './useNotify'
import { tripListKey } from './useTripBundle'

const FAILED = '저장하지 못했어요. 적은 내용은 그대로 있으니 다시 눌러 주세요.'
const SLOW = '오래 걸리고 있어요. 서버가 깨어나는 중이면 1분쯤 걸려요. 다시 누르지 말고 기다려 주세요.'
const UNSURE = '저장됐는지 확인하지 못했어요. 적은 내용은 그대로 있어요. 목록에 없을 때만 다시 눌러 주세요.'
const STILL = '서버가 아직 답하지 않아 보내지 않았어요. 적은 내용은 그대로 있어요. 잠시 뒤에 다시 눌러 주세요.'
const CHECK = '목록을 새로 받았어요. 방금 적은 것이 없을 때만 한 번 더 눌러 주세요.'
const SLOW_MS = 8_000
/** 새 목록을 기다리는 가장 긴 시간 */
const LIST_MS = 15_000

/** 결과를 모르는 저장이 있고 그 뒤로 목록을 새로 받지 못했다. */
let unsure = false

const giveUp = (ms: number) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))

export type SaveResult<T> = { ok: true; value: T } | { ok: false }

export function useSave({ readOnly }: {
  /** `useTripBundle`이나 `useTripList`가 준 값. 사본을 보며 고치는 일을 막는다 */
  readOnly: boolean
}) {
  const { canEdit, online, isViewer } = useAuth()
  const { say, hold, clearUndo } = useNotify()
  const queryClient = useQueryClient()

  /** 고칠 수 없으면 까닭을 알리고 true. 시트를 여는 단추도 이것부터 부른다. */
  const blocked = () => {
    if (canEdit && !readOnly) return false
    say(lockReason(online, canEdit, isViewer))
    return true
  }

  const refetch = () => queryClient.refetchQueries({ queryKey: tripListKey, type: 'active' }, { throwOnError: true })

  /** `ok`가 거짓이면 시트를 닫지 말고 적은 것을 그대로 둔다. */
  const save = async <T,>(work: () => Promise<T>): Promise<SaveResult<T>> => {
    if (blocked()) return { ok: false }
    clearUndo()
    let release = () => {}
    const slow = setTimeout(() => (release = hold(SLOW)), SLOW_MS)
    try {
      // 앞의 결과를 모른 채로 또 보내면 같은 것이 두 번 저장될 수 있다. 목록부터 받아 보게 한다.
      if (unsure) {
        try {
          await Promise.race([refetch(), giveUp(LIST_MS)])
          unsure = false
          say(CHECK)
        } catch {
          say(STILL)
        }
        return { ok: false }
      }
      const value = await work()
      // 목록과 묶음의 키가 모두 ['trips']로 시작하므로 한 번에 새로 온다. 저장은 끝났으니 오래 기다리지 않는다.
      await Promise.race([queryClient.invalidateQueries({ queryKey: tripListKey }), giveUp(LIST_MS)]).catch(() => {})
      return { ok: true, value }
    } catch (err) {
      if (outcomeUnknown(err)) {
        unsure = true
        say(UNSURE)
        void refetch().then(() => (unsure = false), () => {})
      } else {
        const info = toApiError(err)
        if (info.status === 403) void queryClient.invalidateQueries({ queryKey: tripListKey })
        // 401은 로그인 화면이 덮는다. 다시 들어온 뒤에 남아 있어도 맞는 말만 적는다.
        say(info.status === 401 ? FAILED : messageForError(info, FAILED))
      }
      return { ok: false }
    } finally {
      clearTimeout(slow)
      release()
    }
  }

  return {
    blocked,
    save,
    /** 단추의 `locked` 모양. 사본을 보며 새 내용을 부르는 짧은 동안(readOnly만 참)은 모양을 바꾸지 않는다 */
    locked: !canEdit,
  }
}
