import type { ReactNode } from 'react'
import { Button } from './Button'

const NOTCH = 'absolute left-28 narrow:left-24 z-1 -ml-2 size-4 rounded-full border-[1.5px] border-ink bg-paper'

/** 예약 승차권: 왼쪽 날짜와 시각, 오른쪽 예약번호와 "복사". */
export function Ticket({ date, time, code, codeLabel = '예약번호', onCopy }: {
  date: ReactNode
  time?: ReactNode
  code?: string | null
  codeLabel?: string
  onCopy?: () => void
}) {
  return (
    <div className="relative mt-3 grid min-h-17 grid-cols-[112px_minmax(0,1fr)] narrow:grid-cols-[96px_minmax(0,1fr)] rounded-ctl border-[1.5px] border-ink">
      <div className="min-w-0 px-3.5 py-2.5 narrow:px-2.5">
        <b className="block text-18 leading-tight whitespace-nowrap">{date}</b>
        {time && <span className="block text-14 text-ink-2">{time}</span>}
      </div>
      <div className="flex min-w-0 items-center justify-between gap-2 border-l-2 border-dashed border-field px-3.5 py-2.5">
        {code ? (
          <>
            <span className="min-w-0">
              <small className="block text-13 text-ink-2">{codeLabel}</small>
              <b className="block text-16 [overflow-wrap:anywhere]">{code}</b>
            </span>
            {onCopy && (
              <Button onClick={onCopy} className="min-h-11! shrink-0 px-3! text-14!">
                복사
              </Button>
            )}
          </>
        ) : (
          <span className="text-14 text-ink-2">예약번호 없음</span>
        )}
      </div>
      <i aria-hidden="true" className={`${NOTCH} -top-[9px] [clip-path:inset(7.5px_0_0_0)]`} />
      <i aria-hidden="true" className={`${NOTCH} -bottom-[9px] [clip-path:inset(0_0_7.5px_0)]`} />
    </div>
  )
}
