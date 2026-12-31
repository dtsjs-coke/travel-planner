import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type Query } from '@tanstack/react-query'
import { fetchSession, login as apiLogin, logout as apiLogout, pingReady, type Role, type Session } from '../api/auth'
import { onUnauthorized, toApiError } from '../api/client'
import { classifyLoginError, retryUntil, type LoginResult } from '../lib/connection'
import { offlineStore } from '../lib/offlineStore'
import { undoStore } from '../lib/undoStore'
import { dropViewLink, peekViewLink, takeViewLink } from '../lib/viewLink'
import type { TripListItem } from '../types/models'

/**
 * checking: 첫 확인 중 / waking: 서버를 깨우는 중 / unreachable: 3분 동안 못 깨웠거나 오프라인
 * unauthorized: 로그인 화면 / authorized: 편집 가능
 */
export type AuthStatus = 'checking' | 'waking' | 'unreachable' | 'unauthorized' | 'authorized'

interface AuthContextValue {
  status: AuthStatus
  /** 쓰던 중에 로그인이 풀렸다. 화면은 그대로 두고 접속코드 화면을 덮는다(status는 'unauthorized') */
  expired: boolean
  /** 브라우저의 인터넷 연결 여부 */
  online: boolean
  /** 두 사람(`edit`)인지 공유용 코드로 들어온 사람(`view`)인지. 기기에도 적어 오프라인에서도 안다 */
  role: Role
  isViewer: boolean
  /** 두 사람이고 로그인됐고 서버가 깨어 있고 온라인일 때만 true */
  canEdit: boolean
  /** 기기에 저장된 사본이 있는지. 서버를 기다리는 동안 읽기 전용으로 보여 줄 수 있다. */
  hasDeviceCopy: boolean
  login: (passcode: string) => Promise<LoginResult>
  /** 기기 사본을 먼저 지운다. 오프라인이면 다음에 연결될 때 서버에서도 로그아웃한다. */
  logout: () => Promise<void>
  /** "다시 시도" 버튼용 */
  retry: () => void
  /** 공유용 링크로 들어가려고 기다리는 중 */
  linkPending: boolean
  /** 링크의 코드로 들어가지 못했을 때 보일 말 */
  linkError: string | null
  /** 코드를 적어 들어온 뒤 바로 열 여행. 연 뒤에 `clearLanding` */
  landing: number | null
  clearLanding: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

const PENDING_LOGOUT_KEY = 'travel:logout-pending'
const ROLE_KEY = 'travel:role'
const BAD_LINK = '이 링크의 코드가 바뀌었거나 꺼졌어요. 보내 준 사람에게 새 링크를 받아 주세요.'

function storedRole(): Role {
  try {
    return localStorage.getItem(ROLE_KEY) === 'view' ? 'view' : 'edit'
  } catch {
    return 'edit'
  }
}

function storeRole(role: Role | null): void {
  try {
    if (role) localStorage.setItem(ROLE_KEY, role)
    else localStorage.removeItem(ROLE_KEY)
  } catch {
    // 저장소가 막혔으면 이번 방문 안에서만 안다.
  }
}
/** 이 시간 안에 답이 없으면 "깨우는 중"으로 바꾼다. */
const SLOW_AFTER_MS = 4_000

function isLogoutPending(): boolean {
  try {
    return localStorage.getItem(PENDING_LOGOUT_KEY) === '1'
  } catch {
    return false
  }
}

function setLogoutPending(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(PENDING_LOGOUT_KEY, '1')
    else localStorage.removeItem(PENDING_LOGOUT_KEY)
  } catch {
    // 저장소가 막혔으면 이번 방문 안에서만 처리한다.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (isLogoutPending()) return 'unauthorized'
    return navigator.onLine ? 'checking' : 'unreachable'
  })
  const [online, setOnline] = useState(() => navigator.onLine)
  const [expired, setExpired] = useState(false)
  const [role, setRole] = useState<Role>(storedRole)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [landing, setLanding] = useState<number | null>(null)
  const roleRef = useRef(role)
  // 새로 확인을 시작하거나 상태가 정해지면 올려서 이전 반복을 멈춘다.
  const runRef = useRef(0)
  const logoutRef = useRef<Promise<void> | null>(null)
  const statusRef = useRef(status)
  useEffect(() => {
    statusRef.current = status
  }, [status])

  /** 기기에 남긴 것을 지운다. 메모리의 내용(queryClient)은 부른 쪽에서 정한다. */
  const clearDeviceData = useCallback(() => {
    offlineStore.clear()
    undoStore.clear()
    storeRole(null)
  }, [])

  /** 역할이 바뀌면 앞 역할로 받은 것(메모리와 기기 사본)을 비운다. */
  const applyRole = useCallback(
    (next: Role) => {
      if (roleRef.current !== next) {
        queryClient.removeQueries()
        offlineStore.clear()
        undoStore.clear()
      }
      roleRef.current = next
      setRole(next)
      storeRole(next)
      offlineStore.enable()
    },
    [queryClient],
  )

  /** 동행이 이제 볼 수 없는 여행(코드를 바꾸거나 끔)을 기기 사본과 메모리에서 지운다. */
  const keepTrips = useCallback(
    ({ role: by, tripIds }: Session) => {
      if (by !== 'view') return
      offlineStore.keepOnly(tripIds)
      // 키는 `useTripBundle.ts`의 `['trips']`, `['trips', id, 'bundle']`
      const cut = { predicate: ({ queryKey: [head, id] }: Query) => head === 'trips' && typeof id === 'number' && !tripIds.includes(id) }
      queryClient.removeQueries({ ...cut, type: 'inactive' })
      // 보고 있는 여행은 다시 불러 404를 받고 "더는 볼 수 없는 여행"이 된다.
      void queryClient.invalidateQueries(cut)
      const list = queryClient.getQueryData<TripListItem[]>(['trips'])
      if (list?.some((t) => !tripIds.includes(t.id))) {
        queryClient.setQueryData(['trips'], list.filter((t) => tripIds.includes(t.id)))
        void queryClient.invalidateQueries({ queryKey: ['trips'], exact: true })
      }
    },
    [queryClient],
  )

  /** 들어와 있지 않을 때의 마무리: 남은 것을 모두 지우고 접속코드 화면 */
  const signedOut = useCallback(() => {
    clearDeviceData()
    queryClient.clear()
    roleRef.current = 'edit'
    setRole('edit')
    setStatus('unauthorized')
  }, [clearDeviceData, queryClient])

  /**
   * 링크의 코드를 한 번 보낸다. 답이 없을 때만 남겨 두고(다음 연결에 다시), 틀리면 버린다.
   * 돌려주는 값은 들어간 뒤의 세션. `'wait'`면 연결을 기다린다.
   */
  const sendLink = useCallback(async (session: Session | 'unauthorized'): Promise<Session | 'unauthorized' | 'wait'> => {
    const link = peekViewLink()
    if (!link) return session
    if (session !== 'unauthorized' && (session.role === 'edit' || session.tripIds.includes(link.tripId))) {
      dropViewLink()
      return session
    }
    try {
      const done = await apiLogin(link.code)
      dropViewLink()
      setLinkError(null)
      return { role: done.role, tripIds: [...(session === 'unauthorized' ? [] : session.tripIds), link.tripId] }
    } catch (err) {
      const result = classifyLoginError(toApiError(err), navigator.onLine, false)
      if (result.ok) return session
      // 다른 여행을 보던 동행도 기다린다. 그냥 들이면 이 여행이 "더는 볼 수 없는 여행"으로 보인다.
      if (result.reason === 'server_waking' || result.reason === 'unreachable') return 'wait'
      dropViewLink()
      setLinkError(result.reason === 'wrong_passcode' ? BAD_LINK : result.message)
      return session
    }
  }, [])

  const flushLogout = useCallback((): Promise<void> => {
    if (!isLogoutPending()) return Promise.resolve()
    logoutRef.current ??= apiLogout()
      .then(() => setLogoutPending(false))
      .catch(() => {})
      .finally(() => {
        logoutRef.current = null
      })
    return logoutRef.current
  }, [])

  const connect = useCallback(async () => {
    const run = ++runRef.current
    const stale = () => runRef.current !== run
    const waiting = () => setStatus(navigator.onLine ? 'waking' : 'unreachable')

    // 로그아웃 대기 중이면 `me`를 부르지 않고 로그인 화면을 보인 뒤 로그아웃부터 보낸다.
    if (isLogoutPending()) {
      offlineStore.clear()
      await retryUntil({
        attempt: async (timeoutMs) => ((await pingReady(timeoutMs)) ? true : null),
        isCancelled: stale,
      })
      if (stale()) return
      await flushLogout()
      // 나간 기기에서 링크를 열었다.
      if (!peekViewLink() || isLogoutPending() || stale()) return
      const after = await sendLink('unauthorized')
      if (stale() || after === 'unauthorized') return
      if (after === 'wait') return setStatus('unreachable')
      applyRole(after.role)
      keepTrips(after)
      setStatus('authorized')
      return
    }

    const slow = setTimeout(() => {
      if (!stale()) setStatus((s) => (s === 'checking' ? 'waking' : s))
    }, SLOW_AFTER_MS)
    const session = await retryUntil({
      attempt: async (timeoutMs) => {
        if (!(await pingReady(timeoutMs))) return null
        const result = await fetchSession(timeoutMs)
        return result === 'error' ? null : result
      },
      onRetry: waiting,
      isCancelled: stale,
    })
    clearTimeout(slow)
    if (stale()) return
    if (session === null) return setStatus('unreachable')
    const now = await sendLink(session)
    if (stale()) return
    if (now === 'wait') return setStatus('unreachable')
    if (now === 'unauthorized') return signedOut()
    applyRole(now.role)
    keepTrips(now)
    setStatus('authorized')
    // 링크로 새로 열린 여행에 앞의 404가 남아 있을 수 있다.
    if (now !== session) void queryClient.invalidateQueries({ queryKey: ['trips'] })
  }, [applyRole, flushLogout, keepTrips, queryClient, sendLink, signedOut])

  /** 들어와 있는 동행: 다시 연결되거나 창으로 돌아오면, 그사이 끊긴 여행이 있는지 본다. */
  const recheck = useCallback(async () => {
    if (statusRef.current !== 'authorized' || roleRef.current !== 'view') return
    const run = runRef.current
    const session = await fetchSession(15_000)
    if (runRef.current !== run || session === 'error') return
    if (session === 'unauthorized') signedOut()
    else keepTrips(session)
  }, [keepTrips, signedOut])

  /** 화면을 '확인 중'으로 돌리고 처음부터 다시 확인한다. */
  const restart = useCallback(() => {
    setStatus(navigator.onLine ? 'checking' : 'unreachable')
    void connect()
  }, [connect])

  useEffect(() => {
    const unsubscribe = onUnauthorized(() => {
      runRef.current += 1
      // 이미 덮었거나 나간 뒤에 늦게 온 401은 그대로 둔다.
      if (statusRef.current === 'unauthorized') return
      // 두 사람이 들어와 있던 화면이면 그대로 둔다. 적던 것이 시트와 화면에 남아 있어야 한다.
      if (statusRef.current === 'authorized' && roleRef.current === 'edit') {
        clearDeviceData()
        setExpired(true)
        setStatus('unauthorized')
      } else signedOut()
    })
    const reconnect = () => {
      const current = statusRef.current
      if (current === 'unauthorized') void flushLogout()
      else if (current !== 'authorized') restart()
    }
    const handleOnline = () => {
      setOnline(true)
      reconnect()
      void recheck()
    }
    const handleOffline = () => setOnline(false)
    // 열어 둔 창에서 링크를 누르면 `#` 뒤만 바뀐다.
    const handleHash = () => {
      if (takeViewLink()) void connect()
    }
    window.addEventListener('hashchange', handleHash)
    const handleVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (statusRef.current === 'unreachable') restart()
      else void recheck()
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    document.addEventListener('visibilitychange', handleVisible)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 상태는 서버의 답(await) 뒤에 바뀐다
    void connect()
    return () => {
      runRef.current += 1
      unsubscribe()
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('hashchange', handleHash)
      document.removeEventListener('visibilitychange', handleVisible)
    }
  }, [clearDeviceData, connect, flushLogout, recheck, restart, signedOut])

  const login = useCallback(
    async (passcode: string): Promise<LoginResult> => {
      // 보내는 중인 로그아웃이 새 세션을 지우지 않게 먼저 끝낸다.
      await logoutRef.current
      const gaveUp = statusRef.current === 'unreachable'
      let done: Awaited<ReturnType<typeof apiLogin>>
      try {
        done = await apiLogin(passcode)
      } catch (err) {
        return classifyLoginError(toApiError(err), navigator.onLine, gaveUp)
      }
      runRef.current += 1
      setLogoutPending(false)
      dropViewLink()
      setLinkError(null)
      const covered = statusRef.current === 'unauthorized' && document.querySelector('[data-relogin]') !== null
      // 덮인 화면에서 다른 역할로 들어오면 적던 것과 화면을 모두 비우고 처음부터 연다.
      if (covered && done.role !== roleRef.current) {
        clearDeviceData()
        storeRole(done.role)
        // 같은 주소로 다시 열면 열려 있던 시트의 기록이 남는다.
        window.history.replaceState(null, '')
        window.location.replace(done.tripId === null ? '/trips' : `/trips/${done.tripId}`)
        return { ok: true }
      }
      applyRole(done.role)
      if (!covered) setLanding(done.tripId)
      setExpired(false)
      setStatus('authorized')
      // 덮어 둔 동안 실패했거나 낡은 것을 새로 받는다.
      void queryClient.invalidateQueries()
      return { ok: true }
    },
    [applyRole, clearDeviceData, queryClient],
  )

  const logout = useCallback(async () => {
    runRef.current += 1
    statusRef.current = 'unauthorized'
    dropViewLink()
    setLinkError(null)
    setExpired(false)
    setLogoutPending(true)
    signedOut()
    await flushLogout()
  }, [flushLogout, signedOut])

  const clearLanding = useCallback(() => setLanding(null), [])

  const value: AuthContextValue = {
    status,
    expired,
    online,
    role,
    isViewer: role === 'view',
    canEdit: status === 'authorized' && online && role === 'edit',
    hasDeviceCopy: status !== 'unauthorized' && offlineStore.hasCopy(),
    login,
    logout,
    retry: restart,
    linkPending: peekViewLink() !== null,
    linkError,
    landing,
    clearLanding,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/** 서버에서 허용한 여행 화면 안에서만 편집을 연다. 계정 역할은 공유 사용자로 유지한다. */
export function SharedTripEditor({ children }: { children: ReactNode }) {
  const auth = useAuth()
  return (
    <AuthContext value={{ ...auth, isViewer: false, canEdit: auth.status === 'authorized' && auth.online }}>
      {children}
    </AuthContext>
  )
}

/** 공용 부품이 동행에게 고치는 단추를 숨길 때 쓴다 */
// oxlint-disable-next-line react/only-export-components
export function useViewer(): boolean {
  return useAuth().isViewer
}

// 훅을 Provider 옆에 둔다(고치는 동안의 빠른 새로고침에만 영향).
// oxlint-disable-next-line react/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
