import { useNavigate } from 'react-router-dom'
import { useLayers } from '../../hooks/useBackLayer'
import { goBack } from '../../lib/backGuard'
import { SHEET_TITLES } from './sheetNames'

/**
 * 위에 쌓인 시트를 한꺼번에 닫는다. 예: 저장하고 메뉴까지 닫기 `closeSheets()`, 두 장만 `closeSheets(2)`.
 * 하나만 닫을 때는 시트가 받은 `close`를 쓴다.
 */
export function useCloseSheets() {
  const layers = useLayers()
  const navigate = useNavigate()
  return (max = Infinity) => {
    let n = 0
    while (n < max && n < layers.length && Object.hasOwn(SHEET_TITLES, layers[layers.length - 1 - n].name)) n += 1
    if (n) goBack(navigate, n)
  }
}
