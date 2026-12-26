/** `who`, `settings` */
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { updatePerson } from '../../../api/people'
import { updateSettings, type SettingsUpdateInput } from '../../../api/settings'
import { Button } from '../../../components/ui/Button'
import { Chip } from '../../../components/ui/Chip'
import { inputClass } from '../../../components/ui/inputClass'
import { Row, Rows } from '../../../components/ui/Row'
import { Sheet } from '../../../components/ui/Sheet'
import { SwitchRow } from '../../../components/ui/Toggle'
import { useAuth } from '../../../context/AuthContext'
import { useBackLayer } from '../../../hooks/useBackLayer'
import { useNotify } from '../../../hooks/useNotify'
import { ro } from '../../../lib/korean'
import { useWhoAmI } from '../../../hooks/useWhoAmI'
import type { SheetViewProps } from '../../shell/sheets'
import { useCloseSheets } from '../../shell/useCloseSheets'
import { settingsKey, usePeople, useSettings } from '../queries'
import { useAppSave, useRefreshPeople } from './common'

export function WhoSheet({ close }: SheetViewProps) {
  const { say } = useNotify()
  const people = usePeople()
  const me = useWhoAmI(people.data)
  return (
    <Sheet title="이 기기는 누가 쓰나요?" sub="글을 올리거나 지출을 적을 때 이름을 미리 채워 드려요.">
      <div className="grid grid-cols-2 gap-2">
        {people.data
          ?.filter((p) => p.is_member)
          .map((p, i) => (
            <Button
              key={p.id}
              data-autofocus={i === 0 || undefined}
              className="min-h-18 text-20"
              onClick={() => {
                me.setPersonId(p.id)
                close()
                // 시트가 닫힌 뒤에 화면 아래에 뜨게 한다.
                setTimeout(() => say(`${p.name}${ro(p.name)} 기억해 둘게요`), 100)
              }}
            >
              {p.name}
            </Button>
          ))}
      </div>
      <p className="mt-3 text-13 text-ink-2">나중에 설정에서 바꿀 수 있어요.</p>
    </Sheet>
  )
}

export function SettingsSheet({ close }: SheetViewProps) {
  const people = usePeople()
  const settings = useSettings()
  const me = useWhoAmI(people.data)
  const { logout, isViewer } = useAuth()
  const { save, locked } = useAppSave()
  const queryClient = useQueryClient()
  const tools = useBackLayer('tools')
  const closeSheets = useCloseSheets()
  const members = people.data?.filter((p) => p.is_member) ?? []
  const refresh = useRefreshPeople()
  const { say } = useNotify()
  /** 고친 이름만(id → 이름) */
  const [names, setNames] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const renamed = members.filter((p) => names[p.id] !== undefined && names[p.id].trim() !== p.name)

  const saveNames = async () => {
    if (busy) return
    if (!renamed.length) return close()
    if (renamed.some((p) => !names[p.id].trim())) return setError('이름을 적어 주세요.')
    setBusy(true)
    const done = await save(async () => {
      for (const p of renamed) await updatePerson(p.id, { name: names[p.id].trim() })
    })
    if (done.ok) await refresh()
    setBusy(false)
    if (!done.ok) return
    close()
    say('이름을 바꿨어요')
  }

  const change = (input: SettingsUpdateInput) =>
    void save(async () => {
      queryClient.setQueryData(settingsKey, await updateSettings(input))
    })

  return (
    <Sheet
      title="설정"
      unsaved={renamed.length > 0}
      onSubmit={() => void saveNames()}
      footer={renamed.length > 0 && <Button type="submit" variant="primary" locked={locked} busy={busy}>이름 저장</Button>}
    >
      {!isViewer && (
        <>
          <p className="mb-2 text-14 font-bold">이 기기를 쓰는 사람</p>
          <div className="grid grid-cols-2 gap-2">
            {members.map((p, i) => (
              <Chip key={p.id} data-autofocus={i === 0 || undefined} pressed={me.personId === p.id} onClick={() => me.setPersonId(p.id)}>
                {p.name}
              </Chip>
            ))}
          </div>
          <p className="mt-5 mb-2 text-14 font-bold">이름 바꾸기</p>
          <div className="grid grid-cols-2 gap-2">
            {members.map((p, i) => (
              <input
                key={p.id}
                aria-label={`${i + 1}번째 사람 이름`}
                className={inputClass}
                maxLength={10}
                autoComplete="off"
                readOnly={locked}
                value={names[p.id] ?? p.name}
                onChange={(e) => {
                  setError('')
                  setNames((all) => ({ ...all, [p.id]: e.target.value }))
                }}
              />
            ))}
          </div>
          {error && <p role="alert" className="mt-2 text-14 font-bold text-red">{error}</p>}
        </>
      )}
      <Rows className={isViewer ? '-mx-5' : '-mx-5 mt-5 border-t border-line'}>
        {!isViewer && (
          <>
        <SwitchRow
          title="가까운 순서로 놓기"
          sub="순서 바꾸기 화면에 단추가 나와요"
          checked={settings.data?.route_sort_enabled ?? false}
          locked={locked || !settings.data}
          onChange={(v) => change({ route_sort_enabled: v })}
        />
        <SwitchRow
          title="AI 번역"
          sub="번역할 때마다 요금이 조금씩 나와요"
          checked={settings.data?.ai_translate_enabled ?? false}
          locked={locked || !settings.data}
          onChange={(v) => change({ ai_translate_enabled: v })}
        />
          </>
        )}
        <Row icon="tool" title="여행 도구" sub="환율, 회화, 긴급 연락처" onClick={() => tools.open()} />
        <Row
          icon="lock"
          title="이 기기에서 나가기"
          sub="다음에 열 때 접속코드를 다시 물어요"
          onClick={() => {
            closeSheets()
            void logout()
          }}
        />
      </Rows>
    </Sheet>
  )
}
