/** 휴대폰 일정 탭의 지도 크기. 이 기기에 기억한다. */
import { useState } from 'react'

/** 0 목록만, 1 반반, 2 지도 크게 */
export type MapSize = 0 | 1 | 2

const KEY = 'travel:plan-map'

function read(): MapSize {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === '0' ? 0 : saved === '2' ? 2 : 1
  } catch {
    return 1
  }
}

export interface PhoneMap {
  size: MapSize
  setSize: (size: MapSize) => void
  /** 손잡이를 끄는 동안의 지도 높이(px) */
  drag: number | null
  setDrag: (height: number | null) => void
}

export function usePhoneMap(): PhoneMap {
  const [size, setState] = useState(read)
  const [drag, setDrag] = useState<number | null>(null)
  const setSize = (next: MapSize) => {
    setState(next)
    try {
      localStorage.setItem(KEY, String(next))
    } catch {
      // 저장이 막혀 있으면 이번에만 쓴다.
    }
  }
  return { size, setSize, drag, setDrag }
}
