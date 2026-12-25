/** 여행 도구(명세 7.6). value는 여행 id(여행 화면 밖에서 열 때). */
import type { SheetMap } from '../shell/sheets'
import { FxSheet } from './FxSheet'
import { SosSheet } from './SosSheet'
import { TalkSheet } from './TalkSheet'
import { ToolsSheet } from './ToolsSheet'
import { TranslateSheet } from './TranslateSheet'
import { UnitSheet } from './UnitSheet'
import { WeatherSheet } from './WeatherSheet'

export const toolsSheets: SheetMap = {
  tools: ToolsSheet,
  fx: FxSheet,
  unit: UnitSheet,
  talk: TalkSheet,
  sos: SosSheet,
  weather: WeatherSheet,
  translate: TranslateSheet,
}
