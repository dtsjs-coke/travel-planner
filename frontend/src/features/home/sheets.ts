/** 1-가: `who`, `settings`, `menu`, `confirm`, `edit`, `shrink`, `people`, `person`, `persongone`, `same`, `ai`, `viewcode`. */
import type { SheetMap } from '../shell/sheets'
import { AiSheet } from './sheets/AiSheet'
import { PeopleSheet, PersonGoneSheet, PersonSheet, SameSheet } from './sheets/people'
import { SettingsSheet, WhoSheet } from './sheets/settings'
import { ConfirmTripSheet, EditTripSheet, MenuSheet, ShrinkSheet } from './sheets/trip'
import { ViewCodeSheet } from './sheets/viewCode'

export const homeSheets: SheetMap = {
  who: WhoSheet,
  settings: SettingsSheet,
  menu: MenuSheet,
  confirm: ConfirmTripSheet,
  edit: EditTripSheet,
  shrink: ShrinkSheet,
  people: PeopleSheet,
  person: PersonSheet,
  persongone: PersonGoneSheet,
  same: SameSheet,
  ai: AiSheet,
  viewcode: ViewCodeSheet,
}
