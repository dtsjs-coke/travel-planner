import { useCallback, useState, useSyncExternalStore } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { deleteChecklistItem, restoreChecklistItem } from '../api/checklist'
import { toApiError } from '../api/client'
import { deleteExpense, restoreExpense } from '../api/expenses'
import { deleteItem, restoreItem } from '../api/items'
import { deleteNote, deleteReply, restoreNote, restoreReply } from '../api/notes'
import { deleteMemo, restoreMemo } from '../api/route'
import { deleteSavedPlace, restoreSavedPlace } from '../api/savedPlaces'
import { deleteTrip, restoreTrip } from '../api/trips'
import { messageForError } from '../lib/errorMessages'
import { undoKey, undoStore, type TrashKind, type UndoEntry } from '../lib/undoStore'

const ACTIONS: Record<TrashKind, { remove: (id: number) => Promise<unknown>; restore: (id: number) => Promise<unknown> }> = {
  trip: { remove: deleteTrip, restore: restoreTrip },
  item: { remove: deleteItem, restore: restoreItem },
  memo: { remove: deleteMemo, restore: restoreMemo },
  checklist: { remove: deleteChecklistItem, restore: restoreChecklistItem },
  expense: { remove: deleteExpense, restore: restoreExpense },
  note: { remove: deleteNote, restore: restoreNote },
  note_reply: { remove: deleteReply, restore: restoreReply },
  saved_place: { remove: deleteSavedPlace, restore: restoreSavedPlace },
}

// 같은 것을 두 번 보내지 않도록 화면 사이에서 함께 쓴다.
const inFlight = new Set<string>()

function refresh(queryClient: QueryClient) {
  return Promise.all(
    [['trips'], ['days']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  )
}

export type UndoResult = { ok: true } | { ok: false; message: string }

export function useUndo() {
  const queryClient = useQueryClient()
  const entries = useSyncExternalStore(undoStore.subscribe, undoStore.list)
  const [error, setError] = useState<string | null>(null)

  /** 지우고 되돌리기 목록에 올린다. 실패하면 목록에 올리지 않는다. */
  const remove = useCallback(
    async (kind: TrashKind, id: number, label: string): Promise<UndoResult> => {
      const key = undoKey(kind, id)
      if (inFlight.has(key)) return { ok: true }
      inFlight.add(key)
      setError(null)
      try {
        await ACTIONS[kind].remove(id)
        undoStore.push(kind, id, label)
        await refresh(queryClient)
        return { ok: true }
      } catch (err) {
        const message = messageForError(toApiError(err), '지우지 못했어요. 다시 해 주세요.')
        setError(message)
        return { ok: false, message }
      } finally {
        inFlight.delete(key)
      }
    },
    [queryClient],
  )

  /** `key`를 생략하면 가장 최근에 지운 것. 부를 때마다 하나씩 거슬러 올라간다. */
  const undo = useCallback(
    async (key?: string): Promise<UndoResult> => {
      const entry: UndoEntry | undefined = key
        ? undoStore.list().find((e) => e.key === key)
        : undoStore.list().find((e) => !inFlight.has(e.key))
      if (!entry || inFlight.has(entry.key)) return { ok: true }
      inFlight.add(entry.key)
      setError(null)
      try {
        await ACTIONS[entry.kind].restore(entry.id)
        undoStore.remove(entry.key)
        await refresh(queryClient)
        return { ok: true }
      } catch (err) {
        const info = toApiError(err)
        // 404는 다시 해도 안 된다(30일이 지났거나 여행이 지워짐). 그 밖에는 남겨 두고 다시 시도하게 한다.
        if (info.status === 404) undoStore.remove(entry.key)
        const message =
          info.status === 404
            ? '되돌릴 수 없어요. 여행이 지워졌다면 여행부터 되돌려 주세요.'
            : messageForError(info, '되돌리지 못했어요. 다시 해 주세요.')
        setError(message)
        return { ok: false, message }
      } finally {
        inFlight.delete(entry.key)
      }
    },
    [queryClient],
  )

  return {
    /** 앞이 가장 최근 */
    entries,
    latest: entries[0] ?? null,
    remove,
    undo,
    dismiss: undoStore.remove,
    error,
  }
}
