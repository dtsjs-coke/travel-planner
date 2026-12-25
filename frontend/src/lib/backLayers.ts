/**
 * 뒤로 가기로 닫히는 층(시트, 탭)의 계산. 층 목록은 history state에 둔다.
 * 브라우저 뒤로 가기는 늦게 쌓은 것부터 걷어 내므로 시트 -> 탭 -> 화면 순이 된다.
 */

export interface Layer {
  name: string
  value?: string
}

export function readLayers(state: unknown): Layer[] {
  const layers = (state as { layers?: unknown } | null)?.layers
  return Array.isArray(layers) ? layers.filter((l): l is Layer => typeof l?.name === 'string') : []
}

export type LayerAction =
  | { type: 'none' }
  | { type: 'push'; layers: Layer[] }
  | { type: 'replace'; layers: Layer[] }
  /** history를 `steps`만큼 뒤로 */
  | { type: 'back'; steps: number }

export function openLayer(layers: Layer[], name: string, value?: string): LayerAction {
  const index = layers.findIndex((l) => l.name === name)
  if (index < 0) return { type: 'push', layers: [...layers, { name, value }] }
  if (layers[index].value === value) return { type: 'none' }
  return { type: 'replace', layers: layers.map((l, i) => (i === index ? { name, value } : l)) }
}

/** 이 층과 그 위에 쌓인 층을 함께 닫는다. */
export function closeLayer(layers: Layer[], name: string): LayerAction {
  const index = layers.findIndex((l) => l.name === name)
  return index < 0 ? { type: 'none' } : { type: 'back', steps: layers.length - index }
}

/**
 * 맨 위 층을 다른 층으로 바꾼다. 뒤로 가기 한 번이면 맨 위 층을 열기 전으로 간다.
 * `name`이 아래에 이미 열려 있으면 쓰지 말 것(층 수와 방문 기록 수가 어긋난다).
 */
export function swapLayer(layers: Layer[], name: string, value?: string): LayerAction {
  if (layers.length === 0) return openLayer(layers, name, value)
  return { type: 'replace', layers: [...layers.slice(0, -1), { name, value }] }
}

/**
 * 탭을 바꾸기 전에 걷어야 하는 층 수. 탭 층 위에 쌓인 것(순서 바꾸기, 목록, 시트)이 남으면
 * 다른 탭에서 뒤로 가기가 헛돈다. 탭 층이 없으면 모두 걷는다.
 */
export function layersAboveTab(layers: Layer[], name = 'tab'): number {
  return layers.length - 1 - layers.findIndex((l) => l.name === name)
}
