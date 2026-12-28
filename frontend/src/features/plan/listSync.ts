/**
 * 장소 목록과 지도를 맞춰 움직이기(휴대폰 일정, ADR-0020). 누가 움직였는지를 한곳에서 가린다.
 * - 목록을 넘기면: 기준선에 걸린 줄이 "지금 장소"가 되고 지도가 따라간다.
 * - 핀을 누르면: 그 줄로 넘긴다. 이때 생기는 스크롤은 넘긴 것으로 치지 않는다.
 * - 지도를 끌면: 따라가기를 멈춘다. 다시 목록을 넘기거나 "지금 장소로"를 누르면 이어진다.
 */
export interface RowBox {
  id: number
  top: number
  bottom: number
}

export interface Measure {
  rows: RowBox[]
  /** 보이는 높이 */
  viewport: number
  /** 끝까지 넘겼을 때의 `scrollTop` */
  limit: number
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** 이보다 조금 넘어가는 목록은 살짝만 밀어도 끝에 닿으므로 따라가지 않는다. */
const MIN_LIMIT = 40

/** 기준선에 걸린 줄. 기준선은 넘긴 만큼 목록 위에서 아래로 내려가, 처음과 끝 줄도 빠짐없이 걸린다. */
export function stopAtGuide({ rows, viewport, limit }: Measure, top: number): number | null {
  if (!rows.length || limit < MIN_LIMIT) return null
  if (top <= 1) return rows[0].id
  if (top >= limit - 1) return rows[rows.length - 1].id
  const guide = top + viewport * clamp(top / limit, 0, 1)
  return (rows.find((row) => guide <= row.bottom) ?? rows[rows.length - 1]).id
}

/** 이 줄이 다 보이는 자리. `align`이면 이미 보이더라도 기준선이 그 줄에 오게 맞춘다. */
export function visibleScrollTop(row: RowBox, top: number, { viewport, limit }: Measure, align: boolean): number {
  if (!align && row.top >= top && row.bottom <= top + viewport) return top
  const middle = (row.top + row.bottom) / 2
  const preferred = align ? (middle * limit) / (viewport + limit || 1) : middle - viewport / 2
  return clamp(clamp(preferred, row.bottom - viewport, row.top), 0, limit)
}

export interface SyncState {
  id: number | null
  /** 지도가 지금 장소를 따라간다 */
  following: boolean
  /** 아직 지금 장소로 옮기지 않고 하루를 다 보이는 중 */
  overview: boolean
}

interface Io {
  readTop: () => number
  writeTop: (top: number) => void
  measure: () => Measure
  /** 고른 것이나 따라가기가 바뀌었다 */
  changed: (state: SyncState) => void
  /** 지도를 이 장소로 옮긴다 */
  aim: (id: number) => void
  /** 지도가 보이는지. 목록만 볼 때는 줄을 맞추지 않는다 */
  mapOn: () => boolean
  reducedMotion: () => boolean
  hasScrollEnd: boolean
}

export type ListSync = ReturnType<typeof createListSync>

export function createListSync({ readTop, writeTop, measure, changed, aim, mapOn, reducedMotion, hasScrollEnd }: Io) {
  let state: SyncState = { id: null, following: true, overview: true }
  let expectedTop = 0
  let moveFrame = 0
  let readFrame = 0
  let settleFrame = 0
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let needsSettle = false
  let touching = false

  const put = (next: Partial<SyncState>) => {
    const before = state
    state = { ...state, ...next }
    if (before.id !== state.id || before.following !== state.following || before.overview !== state.overview) changed(state)
  }
  const stopMove = () => {
    cancelAnimationFrame(moveFrame)
    moveFrame = 0
  }
  const cancelSettle = () => {
    clearTimeout(settleTimer)
    cancelAnimationFrame(settleFrame)
    settleFrame = 0
    needsSettle = false
  }
  /** 내가 옮긴 자리. 여기서 온 스크롤 알림은 넘긴 것으로 치지 않는다. */
  const write = (top: number) => {
    writeTop(top)
    expectedTop = readTop()
  }
  const moveList = (to: number, immediate: boolean) => {
    stopMove()
    cancelSettle()
    const from = readTop()
    if (immediate || reducedMotion() || Math.abs(to - from) < 1) return write(to)
    write(from)
    const started = performance.now()
    const step = (now: number) => {
      const t = clamp((now - started) / 320, 0, 1)
      write(from + (to - from) * (1 - (1 - t) ** 3))
      moveFrame = t < 1 ? requestAnimationFrame(step) : 0
    }
    moveFrame = requestAnimationFrame(step)
  }
  const reveal = (id: number | null, { immediate = false, align = true } = {}) => {
    const m = measure()
    const row = m.rows.find((r) => r.id === id)
    if (row) moveList(visibleScrollTop(row, readTop(), m, align), immediate)
  }
  /** 멈춘 뒤 지금 줄이 잘려 있으면 가장 적게 움직여 다 보이게 한다. */
  const settle = () => {
    if (settleFrame) return
    settleFrame = requestAnimationFrame(() => {
      settleFrame = 0
      if (!needsSettle || (!hasScrollEnd && touching) || !mapOn()) return
      needsSettle = false
      const { rows, viewport, limit } = measure()
      const row = rows.find((r) => r.id === state.id)
      if (!row || row.bottom - row.top > viewport) return
      const top = readTop()
      const target = clamp(top, Math.max(0, Math.ceil(row.bottom - viewport)), Math.min(limit, Math.floor(row.top)))
      if (Math.abs(target - top) >= 0.5) moveList(target, false)
    })
  }
  const settleLater = () => {
    clearTimeout(settleTimer)
    if (!hasScrollEnd && !touching && needsSettle) settleTimer = setTimeout(settle, 160)
  }

  return {
    state: () => state,
    /** `list`: 목록의 줄을 눌렀다(자리는 그대로). `map`: 핀이나 "다녀왔어요"처럼 밖에서 골랐다 */
    pick(id: number, from: 'list' | 'map') {
      cancelSettle()
      // 누르기 직전에 넘긴 스크롤 알림이 늦게 와도 고른 것이 바뀌지 않게 한다.
      expectedTop = readTop()
      put({ id, following: true, overview: false })
      aim(id)
      if (from === 'map') reveal(id)
    },
    /** 목록이 새로 그려졌다(지도는 하루를 다 보인다). `show`면 이 줄이 보이게 넘기고, 아니면 넘긴 자리를 그대로 둔다. */
    begin(id: number | null, show: boolean) {
      cancelSettle()
      stopMove()
      put({ id, following: true, overview: true })
      expectedTop = readTop()
      if (show && id !== null && id !== measure().rows[0]?.id) reveal(id, { immediate: true, align: false })
    },
    onScroll() {
      if (readFrame) return
      readFrame = requestAnimationFrame(() => {
        readFrame = 0
        const top = readTop()
        if (Math.abs(top - expectedTop) < 0.5 || moveFrame) return
        expectedTop = top
        const id = stopAtGuide(measure(), top)
        if (id !== null && (id !== state.id || !state.following || state.overview)) {
          put({ id, following: true, overview: false })
          aim(id)
        }
        needsSettle = true
        settleLater()
      })
    },
    onScrollEnd: settle,
    onTouch(touches: number) {
      touching = touches > 0
      settleLater()
    },
    /** 손가락, 바퀴, 글쇠가 닿으면 내가 넘기던 것은 멈춘다. */
    onUser() {
      cancelSettle()
      stopMove()
    },
    /** 목록 높이가 바뀌었다. 지금 줄이 보이게만 한다. */
    resized() {
      reveal(state.id, { immediate: true, align: false })
    },
    mapDragged: () => put({ following: false, overview: false }),
    mapFitted: () => put({ following: true, overview: true }),
    recenter() {
      if (state.id === null) return
      put({ following: true, overview: false })
      aim(state.id)
    },
    stop() {
      cancelSettle()
      stopMove()
      cancelAnimationFrame(readFrame)
      readFrame = 0
    },
  }
}
