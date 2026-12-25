/** 1-라: `note`, `tips`, `task`. 컴포넌트를 이 폴더에 만들고 여기 등록한다. */
import type { SheetMap } from '../shell/sheets'
import { NoteSheet } from './NoteSheet'
import { TaskSheet } from './TaskSheet'
import { TipsSheet } from './TipsSheet'

export const prepSheets: SheetMap = { note: NoteSheet, tips: TipsSheet, task: TaskSheet }
