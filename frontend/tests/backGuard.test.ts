import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { NavigateFunction } from 'react-router-dom'
import { goBack, guardBack, installBackGuard } from '../src/lib/backGuard.ts'

/** 방문 기록 흉내: `go`는 나중에 끝나고, 그때 popstate를 부른다. */
function fakeWindow(entries: number) {
  let at = entries - 1
  const queue: number[] = []
  const listeners: ((e: unknown) => void)[] = []
  const win = {
    addEventListener: (_: string, listener: (e: unknown) => void) => void listeners.push(listener),
    history: {
      get state() {
        return { idx: at }
      },
      go: (n: number) => void queue.push(n),
    },
  }
  /** 라우터가 들은 이동 */
  const heard: number[] = []
  const settle = () => {
    while (queue.length) {
      const to = at + queue.shift()!
      if (to < 0 || to >= entries) continue
      at = to
      let stopped = false
      const event = { state: { idx: at }, stopImmediatePropagation: () => (stopped = true) }
      for (const listener of listeners) if (!stopped) listener(event)
      if (!stopped) heard.push(at)
    }
  }
  const navigate = ((n: number) => win.history.go(n)) as unknown as NavigateFunction
  return { win: win as unknown as Window, navigate, heard, settle, back: () => win.history.go(-1), at: () => at }
}

const later = () => new Promise((resolve) => setTimeout(resolve, 250))

test('적던 것이 있으면 뒤로 가기를 제자리로 돌리고 묻는다', async () => {
  const page = fakeWindow(4)
  installBackGuard(page.win)
  let asked = 0
  const release = guardBack(() => (asked += 1), page.win)
  page.back()
  page.settle()
  assert.deepEqual([asked, page.at(), page.heard], [1, 3, []])
  // 빠르게 두 번 눌러도 한 번만 묻고 제자리로 온다.
  page.back()
  page.back()
  page.settle()
  await later()
  page.settle()
  assert.deepEqual([asked, page.at(), page.heard], [2, 3, []])
  // 앱이 닫는 뒤로 가기는 지나간다.
  goBack(page.navigate, 1)
  page.settle()
  assert.deepEqual([asked, page.at(), page.heard], [2, 2, [2]])
  release()
  page.back()
  page.settle()
  assert.deepEqual([asked, page.at(), page.heard], [2, 1, [2, 1]])
})

test('돌아오는 사이에 붙든 자리도 원래 자리다', () => {
  const page = fakeWindow(3)
  installBackGuard(page.win)
  let stay = 0
  let second = () => {}
  const first = guardBack(() => (second = guardBack(() => (stay += 1), page.win)), page.win)
  page.back()
  page.settle()
  first()
  page.back()
  page.settle()
  assert.deepEqual([stay, page.at(), page.heard], [1, 2, []])
  second()
})
