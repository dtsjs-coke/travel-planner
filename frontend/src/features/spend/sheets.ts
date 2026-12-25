/** 1-마: `spend`, `choices`. 컴포넌트를 이 폴더에 만들고 여기 등록한다. */
import type { SheetMap } from '../shell/sheets'
import { ChoicesSheet } from './ChoicesSheet'
import { SpendSheet } from './SpendSheet'

export const spendSheets: SheetMap = { spend: SpendSheet, choices: ChoicesSheet }
