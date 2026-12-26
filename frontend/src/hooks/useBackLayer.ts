import { useCallback, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, type Location, type NavigateFunction } from 'react-router-dom'
import { goBack } from '../lib/backGuard'
import { closeLayer, layersAboveTab, openLayer, readLayers, swapLayer, type LayerAction } from '../lib/backLayers'

// 닫기를 두 번 눌러 화면까지 빠져나가지 않게, 이미 뒤로 가는 중인 항목을 기억한다.
let leavingKey: string | null = null

function useLayerRunner() {
  const location = useLocation()
  const navigate = useNavigate()
  const run = useCallback(
    (action: LayerAction) => perform(action, location, navigate),
    [location, navigate],
  )
  return { layers: readLayers(location.state), run }
}

function perform(action: LayerAction, location: Location, navigate: NavigateFunction) {
  if (action.type === 'none' || leavingKey === location.key) return
  if (action.type === 'back') {
    leavingKey = location.key
    // 같은 항목으로 다시 돌아온 뒤에도 닫히게 푼다.
    window.addEventListener('popstate', () => (leavingKey = null), { once: true })
    goBack(navigate, action.steps)
    return
  }
  const { pathname, search, hash } = location
  void navigate(
    { pathname, search, hash },
    {
      replace: action.type === 'replace',
      state: { ...(location.state as object | null), layers: action.layers },
    },
  )
}

/**
 * 뒤로 가기로 닫히는 시트, 모달. 예: `const sheet = useBackLayer('expense')`
 * `sheet.open(String(id))`, `sheet.isOpen`, `sheet.value`, `sheet.close()`
 * `close()` 직후 같은 손잡이에서 다른 층을 열지 말 것(뒤로 가기는 비동기다).
 */
export function useBackLayer(name: string) {
  const { layers, run } = useLayerRunner()
  const layer = layers.find((l) => l.name === name)
  return {
    isOpen: layer !== undefined,
    value: layer?.value,
    open: (value?: string) => run(openLayer(layers, name, value)),
    close: () => run(closeLayer(layers, name)),
  }
}

/** 뒤로 가기를 누르면 첫 탭으로 돌아가는 탭. 한 번 더 누르면 화면을 나간다. */
export function useBackTab<T extends string>(defaultTab: T, name = 'tab') {
  const { layers, run } = useLayerRunner()
  const layer = layers.find((l) => l.name === name)
  const tab = (layer?.value ?? defaultTab) as T
  const setTab = (next: T) => {
    if (next === tab) return
    run(next === defaultTab ? closeLayer(layers, name) : openLayer(layers, name, next))
  }
  return [tab, setTab] as const
}

/** 지금 쌓인 층(읽기). 무엇이 열려 있는지로 배치를 바꿀 때 쓴다. */
export function useLayers() {
  return readLayers(useLocation().state)
}

/** 맨 위 층을 다른 층으로 바꾼다. 닫고 바로 여는 대신 쓴다. */
export function useSwapLayer() {
  const { layers, run } = useLayerRunner()
  return (name: string, value?: string) => run(swapLayer(layers, name, value))
}

/**
 * 여행 화면의 탭. `useBackTab`과 같지만, 바꿀 때 탭 위에 쌓인 층(순서 바꾸기, 찾기 목록, 시트)을 함께 걷는다.
 * 그래서 시트 안에서 다른 탭으로 보낼 때도 이것 하나를 부르면 된다(`close()`를 먼저 부르지 말 것).
 */
export function useTripTabLayer<T extends string>(defaultTab: T) {
  const current = useLocation()
  const navigate = useNavigate()
  const tab = (readLayers(current.state).find((l) => l.name === 'tab')?.value ?? defaultTab) as T
  // 알림의 "일정 보기"처럼 나중에 불려도 그때의 층으로 셈한다.
  const latest = useRef(current)
  useLayoutEffect(() => {
    latest.current = current
  })

  const apply = (base: ReturnType<typeof readLayers>, next: T, from: Location) => {
    const action = next === defaultTab ? closeLayer(base, 'tab') : openLayer(base, 'tab', next)
    perform(action, from, navigate)
  }

  const setTab = (next: T) => {
    const location = latest.current
    const layers = readLayers(location.state)
    if (next === ((layers.find((l) => l.name === 'tab')?.value ?? defaultTab) as T)) return
    const extra = layersAboveTab(layers)
    if (extra === 0) return apply(layers, next, location)
    // 시트 하나만 떠 있고 탭 층이 없으면 그 자리를 바꾸는 것이 뒤로 가기 한 번으로 끝난다(13.4).
    if (extra === 1 && layers.length === 1 && next !== defaultTab) {
      return perform(swapLayer(layers, 'tab', next), location, navigate)
    }
    if (leavingKey === location.key) return
    leavingKey = location.key
    const base = layers.slice(0, layers.length - extra)
    window.addEventListener(
      'popstate',
      () => {
        leavingKey = null
        // 뒤로 간 자리의 state를 그대로 두고 층만 바꾼다. 주소는 같다.
        setTimeout(() => apply(base, next, { ...location, key: '', state: window.history.state?.usr }))
      },
      { once: true },
    )
    goBack(navigate, extra)
  }
  return [tab, setTab] as const
}
