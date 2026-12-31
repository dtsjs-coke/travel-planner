/** 화면의 들머리: 9.1의 분기와 주소. */
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Loading } from '../../components/ui/Status'
import { useAuth } from '../../context/AuthContext'
import { useNotify } from '../../hooks/useNotify'
import { readLayers } from '../../lib/backLayers'
import LoginPage from '../../routes/LoginPage'
import TripPage from '../../routes/TripPage'
import HomePage from '../home/HomePage'
import NewTripPage from '../home/NewTripPage'
import { NotifyProvider } from './NotifyProvider'
import { paths } from './paths'
import { Relogin } from './Relogin'

// 부품을 모아 보는 화면. 운영 빌드에는 들어가지 않는다.
const PartsPage = import.meta.env.DEV ? lazy(() => import('../dev/PartsPage')) : null

/** Esc로 시트가 아닌 층(고른 곳, 목록, 순서 바꾸기, 위치 찍기)을 닫는다. 시트는 `Sheet`가 닫는다. */
function useEscapeBack() {
  const { state } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const top = readLayers(state).at(-1)
      if (e.key !== 'Escape' || !top || top.name === 'tab') return
      // 시트나 후보 목록이 먼저 처리했으면(`preventDefault`) 넘어간다.
      setTimeout(() => {
        if (!e.defaultPrevented && !document.querySelector('[aria-modal="true"]')) void navigate(-1)
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, navigate])
}

/** 옛 여행 안내 주소 */
function GuideAddress() {
  return <Navigate to={paths.trip(Number(useParams().tripId))} replace />
}

/** 옮기는 동안 쓰던 `/v2/...` 주소(열어 둔 탭) */
function TrialAddress() {
  const { pathname, search } = useLocation()
  return <Navigate to={(pathname.replace(/^\/v2/, '') || '/') + search} replace />
}

function Gate() {
  const { status, expired, hasDeviceCopy, isViewer, linkError, landing, clearLanding } = useAuth()
  const { clearUndo, say } = useNotify()
  const navigate = useNavigate()
  useEscapeBack()
  // 코드를 적어 들어왔으면 그 여행을 바로 연다.
  useEffect(() => {
    if (landing === null || status !== 'authorized') return
    void navigate(paths.trip(landing), { replace: true, state: { fromList: false } })
    clearLanding()
  }, [landing, status, navigate, clearLanding])
  // 다른 여행을 보던 동행이 꺼진 링크를 열면 알리고 목록으로 간다.
  useEffect(() => {
    if (!linkError || status !== 'authorized') return
    say(linkError)
    void navigate(paths.list, { replace: true })
  }, [linkError, status, navigate, say])
  // 로그인 화면이 덮은 동안에는 덮기 전의 주소를 그려, 뒤로 가기가 아래 시트를 닫지 않게 한다.
  const location = useLocation()
  const [held, setHeld] = useState(location)
  if (!expired && held !== location) setHeld(location)
  // 나간 뒤에 앞의 알림이 남지 않게 한다.
  useEffect(() => {
    if (status === 'unauthorized') clearUndo()
  }, [status, clearUndo])

  if (status === 'unauthorized' && !expired) return <LoginPage />
  if (status !== 'authorized' && !expired && !hasDeviceCopy) {
    return status === 'checking' ? (
      <div className="flex h-dvh flex-col">
        <Loading />
      </div>
    ) : (
      <LoginPage />
    )
  }
  return (
    <>
      {expired && <Relogin />}
      <Routes location={expired ? held : location}>
        <Route path="trips" element={<HomePage />} />
        <Route path="trips/new" element={isViewer ? <Navigate to={paths.list} replace /> : <NewTripPage />} />
        <Route path="trips/:tripId" element={<TripPage />} />
        <Route path="trips/:tripId/guide" element={<GuideAddress />} />
        <Route path="*" element={<Navigate to={paths.list} replace />} />
      </Routes>
    </>
  )
}

export default function V2App() {
  // 같은 탭에서 초대코드로 전환해도 편집자의 지출 금액과 되돌리기 알림은 남기지 않는다.
  const { role } = useAuth()
  return (
    <NotifyProvider key={role}>
      <Routes>
        {PartsPage && (
          <Route path="dev/parts" element={<Suspense fallback={<Loading />}><PartsPage /></Suspense>} />
        )}
        <Route path="v2/*" element={<TrialAddress />} />
        <Route path="*" element={<Gate />} />
      </Routes>
    </NotifyProvider>
  )
}
