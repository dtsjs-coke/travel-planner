import { useState } from 'react'
import { Label } from '../../components/ui/Field'
import { inputClass } from '../../components/ui/inputClass'
import { Sheet } from '../../components/ui/Sheet'
import { SOS_COUNTRIES, type SosCountry } from '../../lib/tools/countries'
import type { SheetViewProps } from '../shell/sheets'
import { useToolTrip } from './useToolTrip'

const CALL = 'flex min-h-18 min-w-0 flex-col items-center justify-center rounded-ctl border-[1.5px] border-ink px-2 py-2 text-center font-bold no-underline'

function Call({ label, number }: { label: string; number: string }) {
  return (
    <a href={`tel:${number.replace(/[^0-9+]/g, '')}`} className={CALL}>
      {label}
      <b className="text-22">{number}</b>
    </a>
  )
}

function Numbers({ police, ambulance, fire, note }: SosCountry['emergency']) {
  return (
    <>
      <div className="mt-4 grid auto-cols-fr grid-flow-col gap-2">
        {police === ambulance && ambulance === fire ? (
          <Call label="경찰, 구급, 소방" number={police} />
        ) : (
          <>
            <Call label="경찰" number={police} />
            {ambulance === fire ? (
              <Call label="구급, 소방" number={ambulance} />
            ) : (
              <>
                <Call label="구급" number={ambulance} />
                <Call label="소방" number={fire} />
              </>
            )}
          </>
        )}
      </div>
      {note && <p className="mt-2 text-14 text-ink-2">{note}</p>}
    </>
  )
}

export function SosSheet({ value }: SheetViewProps) {
  const { country: guess, place } = useToolTrip(value)
  const [picked, setCode] = useState<string | null>(null)
  // 여행지를 찾았으면 그 나라만 믿는다. 나라를 모르면 다른 나라 번호를 보여 주지 않고 고르게 한다.
  const code = picked ?? (place ? place.country_code : guess?.code)
  const country = SOS_COUNTRIES.find((c) => c.code === code)

  return (
    <Sheet title="긴급 연락처" sub={country ? `${country.name}에서 바로 걸 수 있는 번호예요.` : '나라를 고르면 번호가 나와요.'}>
      <Label htmlFor="sos-country">나라</Label>
      <select id="sos-country" className={inputClass} value={country?.code ?? ''} onChange={(e) => setCode(e.target.value)}>
        {!country && (
          <option value="" disabled>
            나라를 골라 주세요
          </option>
        )}
        {SOS_COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>
      {country ? (
        <Numbers {...country.emergency} />
      ) : (
        <p className="mt-3 text-14 text-ink-2">
          {place?.country ? `${place.country}의 번호는 아직 없어요. ` : ''}
          목록에 없는 나라는 아래 영사콜센터나 외교부 해외안전여행에서 확인해 주세요.
        </p>
      )}
      {country?.code !== 'KR' && (
        <a href="tel:+82232100404" className={`${CALL} mt-2`}>
          외교부 영사콜센터 (24시간)
          <b className="text-18">+82-2-3210-0404</b>
        </a>
      )}
      {country?.power && (
        <dl className="mt-5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2">
          <dt className="text-ink-2">콘센트</dt>
          <dd>
            {country.power.voltage}, {country.power.frequency}, {country.power.plugs}형 플러그
            {country.power.note && <span className="block text-14 text-ink-2">{country.power.note}</span>}
          </dd>
          <dt className="text-ink-2">팁</dt>
          <dd>{country.tipping}</dd>
          <dt className="text-ink-2">알아 두기</dt>
          <dd>{country.tip}</dd>
        </dl>
      )}
      {country?.code !== 'KR' && (
        <p className="mt-4 text-13 text-ink-2">
          2026년에 적은 정보예요. 떠나기 전에{' '}
          <a href="https://www.0404.go.kr" target="_blank" rel="noopener noreferrer" className="underline">
            외교부 해외안전여행
          </a>
          에서 확인해 주세요.
        </p>
      )}
    </Sheet>
  )
}
