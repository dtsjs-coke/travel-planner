/** `who`, `settings` */
import { useQueryClient } from '@tanstack/react-query'
import { updatePerson } from '../../../api/people'
import { updateSettings, type SettingsUpdateInput } from '../../../api/settings'
import { Button } from '../../../components/ui/Button'
import { Chip } from '../../../components/ui/Chip'
import { inputClass } from '../../../components/ui/inputClass'
import { Row, Rows } from '../../../components/ui/Row'
import { Sheet } from '../../../components/ui/Sheet'
import { SaveState } from '../../../components/ui/Status'
import { SwitchRow } from '../../../components/ui/Toggle'
import { useAuth } from '../../../context/AuthContext'
import { useAutoText, type AutoStatus } from '../../../hooks/useAutoText'
import { useBackLayer } from '../../../hooks/useBackLayer'
import { useNotify } from '../../../hooks/useNotify'
import { ro } from '../../../lib/korean'
import { useWhoAmI } from '../../../hooks/useWhoAmI'
import type { Person } from '../../../types/models'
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

export function SettingsSheet() {
  const people = usePeople()
  const settings = useSettings()
  const me = useWhoAmI(people.data)
  const { logout, isViewer } = useAuth()
  const { save, locked } = useAppSave()
  const queryClient = useQueryClient()
  const tools = useBackLayer('tools')
  const closeSheets = useCloseSheets()
  const members = people.data?.filter((p) => p.is_member) ?? []

  const change = (input: SettingsUpdateInput) =>
    void save(async () => {
      queryClient.setQueryData(settingsKey, await updateSettings(input))
    })

  return (
    <Sheet title="설정">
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
              <NameInput key={p.id} person={p} label={`${i + 1}번째 사람 이름`} />
            ))}
          </div>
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

/** 적다가 쉬면 저장한다. 비우면 저장하지 않고, 나갈 때 원래 이름이 남는다. */
function NameInput({ person, label }: { person: Person; label: string }) {
  const { save, locked } = useAppSave()
  const refresh = useRefreshPeople()
  const auto = useAutoText(person.name, async (value) => {
    const name = value.trim()
    if (!name || name === person.name) return true
    const done = await save(() => updatePerson(person.id, { name }))
    if (done.ok) await refresh()
    return done.ok
  })
  const status: AutoStatus = auto.status
  return (
    <label className="min-w-0">
      <span className="sr-only">{label}</span>
      <input
        className={inputClass}
        maxLength={10}
        value={auto.text}
        readOnly={locked}
        onChange={(e) => auto.setText(e.target.value)}
        onBlur={() => void auto.flush()}
      />
      {status !== 'idle' && (
        <span className="text-13 text-ink-2">
          <SaveState status={status} onRetry={() => void auto.flush()} />
        </span>
      )}
    </label>
  )
}
