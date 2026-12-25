/** 도구를 연 여행과, 거기서 짐작한 나라와 위치. 여행 없이 열면 모두 null. */
import { useQuery } from '@tanstack/react-query'
import { useTripList } from '../../hooks/useTripBundle'
import { COUNTRIES, findCountry } from '../../lib/tools/countries'
import { geocode } from '../../lib/tools/openMeteo'
import { useTripOptional } from '../shell/tripContext'

export function useToolTrip(value?: string) {
  const inTrip = useTripOptional()
  const list = useTripList()
  const trip = inTrip?.bundle.trip ?? (value ? (list.data?.find((t) => t.id === Number(value)) ?? null) : null)

  const token = trip?.destination?.split(/[,/·]/)[0]?.trim() ?? ''
  const geo = useQuery({
    queryKey: ['tools', 'geo', token],
    queryFn: async () => {
      const first = await geocode(token)
      // "일본 오사카"처럼 띄어 쓰면 통째로는 못 찾는다. 마지막 낱말로 한 번 더 찾는다.
      const last = token.split(/\s+/).pop() ?? ''
      return first.data.length === 0 && last.length >= 2 && last !== token ? geocode(last) : first
    },
    enabled: token.length >= 2,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
  })
  const place = geo.data?.data[0] ?? null

  // 달러는 미국 밖에서도 쓰는 나라가 많아 짐작에 쓰지 않는다(캄보디아에 미국 긴급번호가 나왔다).
  const byCurrency = COUNTRIES.filter((c) => c.currency === trip?.local_currency && c.currency !== 'USD')
  const country =
    findCountry(place?.country_code) ??
    COUNTRIES.find((c) => trip?.destination?.includes(c.name)) ??
    (byCurrency.length === 1 ? byCurrency[0] : undefined)

  return { trip, place, country }
}
