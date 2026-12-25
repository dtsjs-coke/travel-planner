import { useState } from 'react'
import { Chip, ChipRow, Segmented } from '../../components/ui/Chip'
import { TextField } from '../../components/ui/Field'
import { Sheet } from '../../components/ui/Sheet'
import { CLOTHES_MEN, CLOTHES_WOMEN, SHOES_MEN, SHOES_WOMEN, UNIT_PAIRS, formatNumber } from '../../lib/tools/units'

type Mode = 'number' | 'shoes' | 'clothes'
type Sex = 'men' | 'women'

const SEXES = [
  { value: 'men', label: '남성' },
  { value: 'women', label: '여성' },
] as const

export function UnitSheet() {
  const [mode, setMode] = useState<Mode>('number')
  const [text, setText] = useState('70')
  const [sex, setSex] = useState<Sex>('men')
  const n = Number(text)
  const valid = text.trim() !== '' && Number.isFinite(n)

  return (
    <Sheet title="단위 바꾸기">
      <ChipRow label="바꿀 것">
        {(
          [
            ['number', '숫자'],
            ['shoes', '신발'],
            ['clothes', '옷'],
          ] as const
        ).map(([id, label]) => (
          <Chip key={id} pressed={mode === id} onClick={() => setMode(id)}>
            {label}
          </Chip>
        ))}
      </ChipRow>

      {mode === 'number' ? (
        <div className="mt-4">
          {/* 영하 온도를 적을 수 있게 글자판을 연다 */}
          <TextField label="숫자" maxLength={8} autoComplete="off" value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.-]/g, ''))} />
          {valid ? (
            <dl className="mt-4 divide-y divide-line">
              {UNIT_PAIRS.map((p) => (
                <div key={p.id} className="flex gap-4 py-2.5">
                  <dt className="w-12 shrink-0 text-ink-2">{p.label}</dt>
                  <dd className="min-w-0 flex-1 break-words">
                    <b className="block">
                      {formatNumber(n)}
                      {p.b.unit} = {formatNumber(p.bToA(n))}
                      {p.a.unit}
                    </b>
                    <span className="block text-14 text-ink-2">
                      {formatNumber(n)}
                      {p.a.unit} = {formatNumber(p.aToB(n))}
                      {p.b.unit}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-4 text-ink-2">숫자를 적어 주세요.</p>
          )}
        </div>
      ) : (
        <>
          <Segmented label="성별" className="mt-4" options={SEXES} value={sex} onChange={setSex} />
          {mode === 'shoes' ? (
            <Table head={['한국(mm)', 'US', 'UK', 'EU']} rows={(sex === 'men' ? SHOES_MEN : SHOES_WOMEN).map((r) => [String(r.kr), r.us, r.uk, r.eu])} />
          ) : (
            <Table head={['한국 상의', 'US, EU']} rows={(sex === 'men' ? CLOTHES_MEN : CLOTHES_WOMEN).map((r) => [r.kr, r.alpha])} />
          )}
          <p className="mt-3 text-13 text-ink-2">브랜드마다 조금씩 달라요. 되도록 직접 신거나 입어 보세요.</p>
        </>
      )}
    </Sheet>
  )
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table className="mt-3 w-full text-center text-15">
      <thead>
        <tr className="border-b border-line text-13 text-ink-2">
          {head.map((h) => (
            <th key={h} className="py-2 font-normal">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]} className="border-b border-line">
            {row.map((cell, i) => (
              <td key={i} className="py-2">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
