import { useSyncExternalStore } from 'react'
import { useAuth } from '../context/AuthContext'
import { getMyPersonId, setMyPersonId, subscribeMyPerson } from '../lib/whoAmI'
import type { Person } from '../types/models'

/** `people`을 주면 없거나 보관된 사람은 고르지 않은 것으로 본다. */
export function useWhoAmI(people?: Person[]) {
  const stored = useSyncExternalStore(subscribeMyPerson, getMyPersonId)
  // 동행은 누구인지 묻지 않고, 기기에 남은 선택도 쓰지 않는다.
  const viewer = useAuth().role === 'view'
  const me = viewer ? null : (people?.find((p) => p.id === stored && !p.is_archived) ?? null)
  const personId = viewer ? null : people ? (me?.id ?? null) : stored
  return {
    personId,
    me,
    /** 한 번 골라 달라고 물어야 할 때 true */
    needsChoice: !viewer && people !== undefined && me === null,
    setPersonId: setMyPersonId,
  }
}
