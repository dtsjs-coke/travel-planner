/** 일정의 상세 보기와 편집은 각각 별도 시트로 등록한다. */
import type { SheetMap } from '../shell/sheets'
import { AddSheet } from './sheets/AddSheet'
import { ArchiveSheet } from './sheets/ArchiveSheet'
import { LegEditSheet, LegSheet } from './sheets/LegSheet'
import { MemoEditSheet, MemoSheet } from './sheets/MemoSheet'
import { PutDaySheet } from './sheets/PutDaySheet'
import { SortSheet } from './sheets/SortSheet'
import { StopFixSheet } from './sheets/StopFixSheet'
import { StopEditSheet, StopSheet } from './sheets/StopSheet'

export const planSheets: SheetMap = {
  stop: StopSheet,
  archive: ArchiveSheet,
  stopedit: StopEditSheet,
  stopfix: StopFixSheet,
  add: AddSheet,
  sort: SortSheet,
  putday: PutDaySheet,
  leg: LegSheet,
  legedit: LegEditSheet,
  memo: MemoSheet,
  memoedit: MemoEditSheet,
}
