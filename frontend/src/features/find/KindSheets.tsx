/** 종류: `kind`(새), `kind-edit`, `kinds`(목록), `kindgone`(지울 때 옮길 곳). */
import { useId, useState } from 'react'
import { toApiError } from '../../api/client'
import { createChoice, deleteChoice, updateChoice } from '../../api/choices'
import { getTripBundle } from '../../api/trips'
import { Button, TextButton } from '../../components/ui/Button'
import { Chip, Swatches } from '../../components/ui/Chip'
import { inputClass } from '../../components/ui/inputClass'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { Row, Rows } from '../../components/ui/Row'
import { Sheet } from '../../components/ui/Sheet'
import { useBackLayer, useSwapLayer } from '../../hooks/useBackLayer'
import { josa } from '../../lib/korean'
import type { Choice } from '../../types/models'
import { Clash } from '../prep/Clash'
import { changedKeys, clashKeys, GONE, orGone, pick } from '../prep/edits'
import type { SheetViewProps } from '../shell/sheets'
import { useTrip, useTripSave } from '../shell/tripContext'
import { colorChoices, placeKinds } from './model'
import { useRegDraft } from './regDraft'

const SHAPES_FREE = [['bed', '침대'], ['spoon', '수저'], ['cup', '컵'], ['bag', '쇼핑백'], ['camera', '카메라'], ['heart', '하트']] as const
const QUICK = [['맛집', 'spoon'], ['카페', 'cup'], ['쇼핑', 'bag'], ['사진 찍을 곳', 'camera'], ['관심 숙소', 'bed']] as const

export function KindSheet({ value, close }: SheetViewProps) {
  return <KindForm fromReg={value === 'reg'} close={close} />
}

export function KindEditSheet({ value, close }: SheetViewProps) {
  const { bundle } = useTrip()
  const [kind] = useState(() => placeKinds(bundle.choices).find((k) => String(k.id) === value))
  if (!kind) {
    return (
      <Sheet title="종류 고치기">
        <p className="text-ink-2">지워진 종류예요.</p>
      </Sheet>
    )
  }
  return <KindForm editing={kind} close={close} />
}

function KindForm({ editing, fromReg, close }: { editing?: Choice; fromReg?: boolean; close: () => void }) {
  const { bundle } = useTrip()
  const { blocked, save, locked } = useTripSave()
  const list = useBackLayer('kinds')
  const swap = useSwapLayer()
  const [, setDraft] = useRegDraft()
  const kinds = placeKinds(bundle.choices)
  const builtin = !!editing?.key
  // `새 종류` 위에 `종류 고치기`가 겹쳐 열린다
  const nameId = useId()
  const [name, setName] = useState(editing?.name ?? '')
  const [colors] = useState(() => colorChoices(kinds, editing ?? null))
  const [color, setColor] = useState(() => editing?.color?.toLowerCase() ?? colors[0][0])
  const [icon, setIcon] = useState(() => editing?.icon ?? (SHAPES_FREE.find(([m]) => !kinds.some((k) => k.icon === m)) ?? SHAPES_FREE[0])[0])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const formOf = (k: Choice) => ({ name: k.name, color: k.color?.toLowerCase() ?? colors[0][0], icon: k.icon ?? icon })
  /** 고치기를 시작할 때의 값. 바꾼 칸만 보내는 기준 */
  const [start, setStart] = useState(() => editing && formOf(editing))
  const [clash, setClash] = useState<{ keys: ('name' | 'color' | 'icon')[]; theirs: ReturnType<typeof formOf> } | null>(null)

  const submit = async (base = start) => {
    if (busy || blocked()) return
    const trimmed = name.trim()
    if (!trimmed) return setError('이름을 적어 주세요.')
    const mine = { name: trimmed, color, icon }
    // 고칠 때는 연 뒤에 바꾼 칸만 보낸다(남이 고친 다른 칸을 덮지 않게).
    const keys = base ? changedKeys(base, mine) : []
    if (editing && !keys.length) return close()
    setBusy(true)
    const done = await save(async () => {
      if (!editing || !base) return createChoice({ kind: 'place_category', ...mine })
      const latest = placeKinds((await getTripBundle(bundle.trip.id)).choices).find((k) => k.id === editing.id)
      if (!latest) return GONE
      const theirs = formOf(latest)
      const clashed = clashKeys(base, mine, theirs)
      return clashed.length ? { clashed, theirs } : orGone(updateChoice(editing.id, pick(mine, keys)))
    })
    setBusy(false)
    if (!done.ok) return
    setClash(null)
    if (done.value === GONE) return setError('그사이 지워진 종류예요. 필요하면 새 종류로 만들어 주세요.')
    if ('clashed' in done.value) return setClash({ keys: done.value.clashed, theirs: done.value.theirs })
    const { id } = done.value
    if (fromReg) setDraft((d) => d && { ...d, categoryId: id })
    close()
  }

  /** 바뀐 칸의 기준을 최신 값으로. `take`면 내 칸도 최신 값으로 바꾼다. */
  const settle = (take: boolean) => {
    const { keys, theirs } = clash!
    const base = { ...start!, ...pick(theirs, keys) }
    setStart(base)
    setClash(null)
    if (!take) return void submit(base)
    if (keys.includes('name')) setName(theirs.name)
    if (keys.includes('color')) setColor(theirs.color)
    if (keys.includes('icon')) setIcon(theirs.icon)
  }

  const del = async () => {
    if (!editing || busy || blocked()) return
    setBusy(true)
    // 담은 곳이 있으면 몇 곳인지 받아서 옮길 곳을 묻는다.
    const done = await save(async () => {
      try {
        await deleteChoice(editing.id)
        return null
      } catch (err) {
        const info = toApiError(err)
        if (info.code === 'category_in_use') return info.meta.count ?? 0
        throw err
      }
    })
    setBusy(false)
    if (!done.ok) return
    if (done.value === null) close()
    else swap('kindgone', `${editing.id}:${done.value}`)
  }

  return (
    <Sheet
      title={editing ? '종류 고치기' : '새 종류'}
      onSubmit={() => void submit()}
      unsaved={start ? changedKeys(start, { name, color, icon }).length > 0 : !!name.trim()}
      footer={
        <Button type="submit" variant="primary" locked={locked} busy={busy}>
          {editing ? '저장' : '만들기'}
        </Button>
      }
    >
      <label className="mb-1.5 block text-14 font-bold" htmlFor={nameId}>이름</label>
      <div className="flex items-center gap-2.5">
        <PlaceMark icon={icon} color={color} size={44} />
        <input
          id={nameId}
          data-autofocus
          className={inputClass}
          maxLength={12}
          value={name}
          placeholder="예: 관심 숙소"
          autoComplete="off"
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </div>
      {error && <p role="alert" className="mt-2 text-14 text-red">{error}</p>}
      {clash && (
        <Clash
          name={clash.theirs.name}
          rows={clash.keys.map((k) =>
            k === 'name' ? { label: '이름', value: clash.theirs.name } : k === 'color' ? { label: '색', value: '다른 색으로 바뀜' } : { label: '모양', value: '다른 모양으로 바뀜' },
          )}
          onMine={() => settle(false)}
          onTheirs={() => settle(true)}
        />
      )}
      {!editing && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {QUICK.filter(([q]) => !kinds.some((k) => k.name === q)).map(([q, m]) => (
            <Chip
              key={q}
              onClick={() => {
                setName(q)
                setIcon(m)
                setError('')
              }}
            >
              {q}
            </Chip>
          ))}
        </div>
      )}
      <p className="mt-4 mb-1.5 text-14 font-bold">색</p>
      <Swatches label="색" value={color} onChange={setColor} options={colors.map(([c, n]) => ({ value: c, name: n, color: c }))} />
      {!builtin && (
        <>
          <p className="mt-4 mb-1.5 text-14 font-bold">모양</p>
          <Swatches label="모양" value={icon} onChange={setIcon} options={SHAPES_FREE.map(([m, n]) => ({ value: m as string, name: n, art: <PlaceMark icon={m} color={color} size={30} /> }))} />
        </>
      )}
      {editing && !builtin && (
        <div className="mt-4">
          <TextButton danger icon="trash" locked={locked} onClick={() => void del()}>이 종류 지우기</TextButton>
        </div>
      )}
      {!editing && !fromReg && (
        <div className="mt-3">
          <TextButton onClick={() => list.open()}>있는 종류 고치기</TextButton>
        </div>
      )}
    </Sheet>
  )
}

export function KindsSheet() {
  const { bundle } = useTrip()
  const edit = useBackLayer('kind-edit')
  const { blocked, locked } = useTripSave()
  return (
    <Sheet title="종류 고치기">
      <Rows className="-mx-5">
        {placeKinds(bundle.choices).map((k) => (
          <Row
            key={k.id}
            locked={locked}
            icon={<PlaceMark icon={k.icon} color={k.color} size={30} />}
            title={k.name}
            sub={k.key ? '기본 종류라서 지울 수 없어요' : `이 여행에 담은 곳 ${bundle.saved_places.filter((p) => p.category_id === k.id).length}곳`}
            onClick={() => !blocked() && edit.open(String(k.id))}
          />
        ))}
      </Rows>
    </Sheet>
  )
}

export function KindGoneSheet({ value, close }: SheetViewProps) {
  const { bundle } = useTrip()
  const { blocked, save, locked } = useTripSave()
  const [id, count] = (value ?? '').split(':').map(Number)
  const kinds = placeKinds(bundle.choices)
  const [kind] = useState(() => kinds.find((k) => k.id === id))
  const [to, setTo] = useState(() => kinds.find((k) => k.key === 'other')?.id ?? 0)
  const [busy, setBusy] = useState(false)
  if (!kind) {
    return (
      <Sheet title="종류를 지울까요?">
        <p className="text-ink-2">이미 지워진 종류예요.</p>
      </Sheet>
    )
  }

  const gone = async () => {
    if (busy || blocked()) return
    setBusy(true)
    const done = await save(() => deleteChoice(id, to))
    setBusy(false)
    if (done.ok) close()
  }

  return (
    <Sheet
      title={`${kind.name}${josa(kind.name, '을', '를')} 지울까요?`}
      footer={
        <>
          <Button data-autofocus onClick={close}>그대로 두기</Button>
          <Button variant="danger" locked={locked} busy={busy} onClick={() => void gone()}>옮기고 지우기</Button>
        </>
      }
    >
      <p>여기에 담은 {count}곳을 옮길 종류를 골라 주세요.</p>
      <div role="group" aria-label="옮길 종류" className="mt-3 grid grid-cols-2 gap-1.5">
        {kinds
          .filter((k) => k.id !== id)
          .map((k) => (
            <Chip key={k.id} kind="toggle" pressed={k.id === to} onClick={() => setTo(k.id)} className="justify-start px-2.5 text-left text-14">
              <PlaceMark icon={k.icon} color={k.color} size={28} />
              {k.name}
            </Chip>
          ))}
      </div>
      <p className="mt-3 text-13 text-ink-2">다른 여행에 담은 곳과 최근에 지운 곳까지 센 수라서, 지금 보이는 것보다 많을 수 있어요.</p>
    </Sheet>
  )
}
