/** 주변 찾기와 종류의 시트(7.3). */
import type { SheetMap } from '../shell/sheets'
import { CandsSheet } from './CandsSheet'
import { KindEditSheet, KindGoneSheet, KindSheet, KindsSheet } from './KindSheets'
import { RegSheet } from './RegSheet'

export const findSheets: SheetMap = {
  reg: RegSheet,
  cands: CandsSheet,
  kind: KindSheet,
  'kind-edit': KindEditSheet,
  kinds: KindsSheet,
  kindgone: KindGoneSheet,
}
