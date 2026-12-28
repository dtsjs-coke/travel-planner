/** 지운 것을 차례로 되돌리기 위한 저장소(명세 5장). 메모리에만 둔다. */

export type TrashKind =
  | 'trip'
  | 'item'
  | 'memo'
  | 'checklist'
  | 'expense'
  | 'note'
  | 'note_reply'
  | 'saved_place'

export interface UndoEntry {
  /** `kind:id` */
  key: string
  kind: TrashKind
  id: number
  /** 화면에 보여 줄 이름("이치란 라멘") */
  label: string
  deletedAt: number
}

export function undoKey(kind: TrashKind, id: number): string {
  return `${kind}:${id}`
}

export function createUndoStore(limit = 50) {
  // 앞이 가장 최근. useSyncExternalStore가 비교할 수 있게 바뀔 때마다 새 배열을 만든다.
  let entries: readonly UndoEntry[] = []
  const listeners = new Set<() => void>()

  function set(next: readonly UndoEntry[]) {
    entries = next
    listeners.forEach((listener) => listener())
  }

  return {
    list: () => entries,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    push(kind: TrashKind, id: number, label: string, deletedAt = Date.now()) {
      const key = undoKey(kind, id)
      set([{ key, kind, id, label, deletedAt }, ...entries.filter((e) => e.key !== key)].slice(0, limit))
    },
    remove(key: string) {
      set(entries.filter((e) => e.key !== key))
    },
    clear() {
      set([])
    },
  }
}

export const undoStore = createUndoStore()
