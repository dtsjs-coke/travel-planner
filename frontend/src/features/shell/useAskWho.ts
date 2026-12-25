import { useEffect, useRef } from 'react'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useWhoAmI } from '../../hooks/useWhoAmI'
import type { Person } from '../../types/models'
import { SHEETS } from './sheets'

/** 처음 들어왔을 때 `who` 시트를 한 번 연다. 닫고 지나가면 이번 방문에는 다시 묻지 않는다. */
let asked = false

export function useAskWho(people: Person[] | undefined, ready: boolean) {
  const { needsChoice } = useWhoAmI(people)
  const sheet = useBackLayer('who')
  const open = useRef(sheet.open)
  useEffect(() => {
    open.current = sheet.open
  })
  useEffect(() => {
    if (asked || !ready || !needsChoice || !SHEETS.who) return
    asked = true
    open.current()
  }, [needsChoice, ready])
}
