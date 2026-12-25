/** 1-나: `stop`, `stopfix`, `add`, `sort`, `putday`. 컴포넌트를 이 폴더에 만들고 여기 등록한다. */
import type { SheetMap } from '../shell/sheets'
import { AddSheet } from './sheets/AddSheet'
import { PutDaySheet } from './sheets/PutDaySheet'
import { SortSheet } from './sheets/SortSheet'
import { StopFixSheet } from './sheets/StopFixSheet'
import { StopSheet } from './sheets/StopSheet'

export const planSheets: SheetMap = { stop: StopSheet, stopfix: StopFixSheet, add: AddSheet, sort: SortSheet, putday: PutDaySheet }
