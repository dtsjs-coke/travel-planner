/**
 * 둘이 함께 쓰는 글 고치기: 연 뒤에 내가 바꾼 칸만 보내고, 같은 칸을 그사이 남이 바꿨으면 묻는다.
 * 화면을 만지지 않는다.
 */
import { toApiError } from '../../api/client'

export const changedKeys = <T extends object>(base: T, mine: T) => (Object.keys(mine) as (keyof T)[]).filter((k) => mine[k] !== base[k])

export const pick = <T extends object>(from: T, keys: (keyof T)[]) => Object.fromEntries(keys.map((k) => [k, from[k]])) as Partial<T>

/** 내가 바꾼 칸 가운데, 남도 바꿨고 값이 서로 다른 칸 */
export const clashKeys = <T extends object>(base: T, mine: T, theirs: T) =>
  changedKeys(base, mine).filter((k) => theirs[k] !== base[k] && theirs[k] !== mine[k])

export const GONE = 'gone' as const

/** 그사이 지워진 것(404)이면 오류 대신 `GONE`을 돌려준다. */
export async function orGone<T>(work: Promise<T>): Promise<T | typeof GONE> {
  try {
    return await work
  } catch (err) {
    if (toApiError(err).status === 404) return GONE
    throw err
  }
}
