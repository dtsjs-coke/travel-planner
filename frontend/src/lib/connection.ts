/** 서버 깨우기 반복과 로그인 결과 분류(v2 명세 2.2). 순수 함수라 시험할 수 있다. */
import type { ApiErrorInfo } from './apiError.ts'
import { messageForError } from './errorMessages.ts'

export const WAKE_INTERVAL_MS = 3_000
/** 앞단이 막는 1~2분(`isBlocked`)과 서버가 켜지는 1분을 덮는다. */
export const WAKE_MAX_MS = 180_000

export interface RetryOptions<T> {
  /** 성공하면 값, 아직이면 null. `timeoutMs`는 남은 시간을 넘지 않는다. */
  attempt: (timeoutMs: number) => Promise<T | null>
  onRetry?: () => void
  isCancelled?: () => boolean
  intervalMs?: number
  maxMs?: number
  attemptTimeoutMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** 3초 간격으로 최대 3분까지 다시 부른다. 포기하거나 취소되면 null. */
export async function retryUntil<T>({
  attempt,
  onRetry,
  isCancelled = () => false,
  intervalMs = WAKE_INTERVAL_MS,
  maxMs = WAKE_MAX_MS,
  attemptTimeoutMs = 15_000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: RetryOptions<T>): Promise<T | null> {
  const deadline = now() + maxMs
  while (!isCancelled()) {
    const result = await attempt(Math.max(1_000, Math.min(attemptTimeoutMs, deadline - now())))
    if (isCancelled()) return null
    if (result !== null) return result
    if (now() + intervalMs >= deadline) return null
    onRetry?.()
    await sleep(intervalMs)
  }
  return null
}

/**
 * 서버 앞단(Render의 Cloudflare)이 "사람인지 확인" 페이지로 막은 응답. 우리 서버의 429가 아니다.
 * 서버에 닿기 전에 막힌 것이라, 저장 요청도 다시 보내면 된다(두 번 저장되지 않는다).
 */
export function isBlocked(headers: unknown): boolean {
  return (headers as Record<string, unknown> | null | undefined)?.['cf-mitigated'] === 'challenge'
}

/** 막히면 잠깐씩 쉬었다가 다시 보낸다. 그래도 막혀 있으면 마지막 오류를 던진다. */
export async function resendWhileBlocked<T>(
  send: () => Promise<T>,
  blocked: (err: unknown) => boolean,
  waits: readonly number[] = [1_000, 3_000, 5_000],
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (const wait of waits) {
    try {
      return await send()
    } catch (err) {
      if (!blocked(err)) throw err
      await sleep(wait)
    }
  }
  return send()
}

export type LoginResult =
  | { ok: true }
  | {
      ok: false
      reason: 'wrong_passcode' | 'too_many_attempts' | 'server_waking' | 'unreachable' | 'unknown'
      /** 화면에 그대로 보여 줄 문구 */
      message: string
      /** `too_many_attempts`일 때 남은 초 */
      retryAfter?: number
    }

/** `online`은 navigator.onLine, `gaveUp`은 3분 동안 깨우지 못한 상태인지. */
export function classifyLoginError(info: ApiErrorInfo, online: boolean, gaveUp: boolean): LoginResult {
  if (info.code === 'too_many_attempts' || info.status === 429) {
    return {
      ok: false,
      reason: 'too_many_attempts',
      message: messageForError({ ...info, code: 'too_many_attempts' }),
      retryAfter: info.meta.retry_after,
    }
  }
  if (info.status === 401) {
    return { ok: false, reason: 'wrong_passcode', message: messageForError({ ...info, code: 'wrong_passcode' }) }
  }
  // status 0 = 응답 없음 또는 200 안내 페이지
  if (info.status === 0 || info.status >= 500) {
    if (!online || gaveUp) {
      return {
        ok: false,
        reason: 'unreachable',
        message: '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.',
      }
    }
    return {
      ok: false,
      reason: 'server_waking',
      message: '서버를 깨우는 중이에요. 1분쯤 뒤에 다시 눌러 주세요.',
    }
  }
  return { ok: false, reason: 'unknown', message: messageForError(info, '들어가지 못했어요. 다시 해 주세요.') }
}
