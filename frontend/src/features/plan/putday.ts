/**
 * `putday` 시트를 여는 값(1-다가 쓴다).
 * 담아 둔 곳: `useBackLayer('putday').open(putDayValue({ savedId }))`
 * 아직 담지 않은 찾은 곳: `putDayValue({ place })` — `NearbyPlace`를 그대로 넘기면 된다.
 */
export interface PutPlace {
  place_id: string | null
  name: string
  address: string | null
  lat: number | null
  lng: number | null
  type_label: string | null
  region: string | null
}

export type PutDayValue = { savedId: number } | { place: PutPlace }

export const putDayValue = (value: PutDayValue) => JSON.stringify(value)
