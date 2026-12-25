/** 시트 이름(= `useBackLayer`의 층 이름)과 등록. 묶음 담당은 자기 폴더의 `sheets.ts`만 고친다. */
import type { ComponentType } from 'react'
import { findSheets } from '../find/sheets'
import { homeSheets } from '../home/sheets'
import { planSheets } from '../plan/sheets'
import { prepSheets } from '../prep/sheets'
import { spendSheets } from '../spend/sheets'
import { toolsSheets } from '../tools/sheets'
import type { SheetName } from './sheetNames'

export interface SheetViewProps {
  /** `open(value)`에 넣은 값 */
  value?: string
  close: () => void
}

export type SheetMap = Partial<Record<SheetName, ComponentType<SheetViewProps>>>

export const SHEETS: SheetMap = {
  ...homeSheets,
  ...planSheets,
  ...findSheets,
  ...prepSheets,
  ...spendSheets,
  ...toolsSheets,
}
