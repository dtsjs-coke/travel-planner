/** 로그인(명세 6.1, 9.4). 깨우는 중에 누르면 접속코드를 메모리에만 들고 있다가 한 번 보낸다. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Spinner } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { cx } from '../components/ui/cx'
import { inputClass } from '../components/ui/inputClass'
import { DuoSign } from '../components/ui/StationSign'
import { useAuth } from '../context/AuthContext'
import { formatWait } from '../lib/errorMessages'
import { josa } from '../lib/korean'
import { DEFAULT_NAMES } from '../lib/names'

/** 받침 있는 이름은 "희경이"처럼 부른다. */
const withI = (name: string) => name + josa(name, '이', '')

type Result =
  | { kind: 'empty' | 'checking' | 'wrong' | 'waking' | 'down' }
  | { kind: 'blocked'; wait: number; until: number }
  | { kind: 'other'; message: string }
  | null

type View = 'idle' | 'empty' | 'checking' | 'wrong' | 'blocked' | 'waking' | 'queued' | 'down' | 'offline' | 'other'

const TEXT: Record<Exclude<View, 'idle' | 'blocked' | 'other'>, string> = {
  empty: '접속코드를 적어 주세요.',
  checking: '확인하고 있어요.',
  wrong: '접속코드가 달라요. 대문자나 띄어쓰기가 들어가지 않았는지 봐 주세요.',
  waking: '서버를 깨우는 중이에요. 오랜만에 열면 1분쯤 걸려요. 접속코드를 먼저 적어 두셔도 돼요.',
  queued: '적어 둔 접속코드로 서버가 깨어나는 대로 들어갈게요.',
  down: '서버에 연결하지 못했어요. 접속코드가 틀린 건 아니에요.',
  offline: '인터넷이 끊겨 있어요. 연결되면 들어갈 수 있어요.',
}

export default function LoginPage({ expired }: { expired?: boolean }) {
  const { login, status, online, retry, linkPending, linkError } = useAuth()
  const [passcode, setPasscode] = useState('')
  const [show, setShow] = useState(false)
  const [result, setResult] = useState<Result>(null)
  const [queued, setQueued] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const connecting = status === 'checking' || status === 'waking'

  const view: View =
    result?.kind === 'blocked' || result?.kind === 'checking'
      ? result.kind
      : status === 'unreachable' || result?.kind === 'down'
        ? online ? 'down' : 'offline'
        : queued
          ? 'queued'
          : status === 'waking'
            ? 'waking'
            : (result?.kind ?? 'idle')

  const send = async (value: string) => {
    setResult({ kind: 'checking' })
    const done = await login(value)
    if (done.ok) return
    if (done.reason === 'wrong_passcode') {
      setResult({ kind: 'wrong' })
      requestAnimationFrame(() => input.current?.focus())
    } else if (done.reason === 'too_many_attempts') {
      const wait = done.retryAfter ?? 60
      setResult({ kind: 'blocked', wait, until: Date.now() + wait * 1000 })
    } else if (done.reason === 'server_waking') setResult({ kind: 'waking' })
    else if (done.reason === 'unreachable') setResult({ kind: 'down' })
    else setResult({ kind: 'other', message: done.message })
  }

  // 줄 서 있던 접속코드는 서버가 "로그인이 필요해요"라고 답하면 한 번만 보낸다.
  const queuedRef = useRef<string | null>(null)
  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  })
  useEffect(() => {
    if (status !== 'unauthorized' && status !== 'unreachable') return
    const value = queuedRef.current
    queuedRef.current = null
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 바깥(서버 상태)이 바뀐 것에 맞춘다
    setQueued(false)
    if (status === 'unauthorized' && value !== null) void sendRef.current(value)
  }, [status])

  // 막힘은 시간이 되면 풀린다.
  const until = result?.kind === 'blocked' ? result.until : null
  useEffect(() => {
    if (until === null) return
    const timer = setTimeout(() => setResult(null), Math.max(0, until - Date.now()))
    return () => clearTimeout(timer)
  }, [until])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (view === 'down' || view === 'offline') {
      setResult(null)
      retry()
      return
    }
    if (view === 'blocked' || view === 'queued' || view === 'checking') return
    if (!passcode) {
      setResult({ kind: 'empty' })
      input.current?.focus()
      return
    }
    if (connecting) {
      queuedRef.current = passcode
      setQueued(true)
      return
    }
    void send(passcode)
  }

  const bad = (view === 'idle' && !!linkError) || view === 'empty' || view === 'wrong' || view === 'blocked' || view === 'other' || view === 'down' || view === 'offline'
  const busy = view === 'checking' || view === 'waking' || view === 'queued'
  const message =
    view === 'idle'
      ? (linkError ?? '')
      : view === 'blocked' && result?.kind === 'blocked'
        ? `여러 번 틀려서 잠시 막아 뒀어요. ${formatWait(result.wait)} 뒤에 다시 적어 주세요.`
        : view === 'other' && result?.kind === 'other'
          ? result.message
          : view === 'waking' && linkPending
            ? '보내 준 링크로 서버가 깨어나는 대로 들어갈게요. 오랜만에 열면 1분쯤 걸려요.'
            : TEXT[view as keyof typeof TEXT]
  const down = view === 'down' || view === 'offline'

  return (
    <main className="flex h-dvh flex-col overflow-y-auto px-6 py-8">
      <form className="m-auto w-full max-w-90 md:max-w-100" noValidate onSubmit={submit}>
        <h1 className="sr-only">{`${withI(DEFAULT_NAMES[0])}${josa(withI(DEFAULT_NAMES[0]), '과', '와')} ${withI(DEFAULT_NAMES[1])}의 여행일정`}</h1>
        <div className="mb-11">
          <DuoSign left={DEFAULT_NAMES[0]} right={DEFAULT_NAMES[1]} title="여행일정" moving={view === 'waking' || view === 'queued'} />
        </div>
        {expired && (
          <p className="mb-5 text-15 break-keep">
            <b className="block">로그인이 풀렸어요.</b>
            적던 것은 그대로 있어요. 들어온 뒤에 저장을 한 번 더 눌러 주세요.
          </p>
        )}
        <label htmlFor="passcode" className="mb-2 block text-14 font-bold">접속코드</label>
        <div className="relative">
          <input
            ref={input}
            id="passcode"
            type={show ? 'text' : 'password'}
            value={passcode}
            onChange={(e) => {
              setPasscode(e.target.value)
              if (result && result.kind !== 'blocked' && result.kind !== 'checking') setResult(null)
            }}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            disabled={view === 'blocked'}
            aria-invalid={view === 'wrong' || view === 'empty' || undefined}
            aria-describedby="login-say"
            className={cx(inputClass, 'min-h-13 pr-19')}
          />
          <button type="button" aria-pressed={show} onClick={() => setShow(!show)} className="absolute top-1 right-1 h-11 rounded-lg px-3 text-14 font-bold">
            {show ? '가리기' : '보기'}
          </button>
        </div>
        <p id="login-say" role={bad ? 'alert' : 'status'} className={cx('mt-2.5 flex min-h-11 items-start gap-2 text-14', bad && 'font-bold text-red')}>
          {message && (
            <>
              {busy ? <Spinner className="mt-0.5" /> : <Icon name="warn" size={18} className="mt-0.5" />}
              <span className="min-w-0">{message}</span>
            </>
          )}
        </p>
        <Button
          type="submit"
          variant="primary"
          big
          wide
          icon={down ? 'refresh' : undefined}
          disabled={view === 'blocked' || view === 'queued' || view === 'checking'}
        >
          {down ? '다시 연결하기' : '들어가기'}
        </Button>
      </form>
    </main>
  )
}
