/**
 * 기기 사본(v2 명세 12.3, ADR-0018): 여행 목록과 최근에 본 여행 5개의 묶음.
 * 저장소가 막혔거나 가득 차도 예외를 던지지 않고 "사본 없음"처럼 동작한다.
 */
import type { TripBundle, TripListItem } from '../types/models.ts'

export const SUPPORTED_BUNDLE_VERSION = 1
export const MAX_BUNDLES = 5

const PREFIX = 'travel:copy:'
/** 저장 모양이 바뀌면 올린다. 다른 버전의 키는 지운다. */
const SCHEMA = `${PREFIX}v1:`
const LIST_KEY = `${SCHEMA}trips`
const INDEX_KEY = `${SCHEMA}index`
const bundleKey = (tripId: number) => `${SCHEMA}bundle:${tripId}`

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

export interface Saved<T> {
  data: T
  /** 저장한 시각(ms). "몇 시에 본 내용"에 쓴다. */
  savedAt: number
}

function isBundle(value: unknown): value is TripBundle {
  const b = value as TripBundle | null
  if (!b || typeof b !== 'object' || b.version !== SUPPORTED_BUNDLE_VERSION) return false
  if (typeof b.trip?.id !== 'number' || !b.expense_summary) return false
  const lists = [b.days, b.participants, b.people, b.choices, b.currencies, b.expenses, b.checklist, b.notes, b.saved_places]
  return lists.every(Array.isArray) && b.days.every((day) => Array.isArray(day?.items))
}

function isTripList(value: unknown): value is TripListItem[] {
  return Array.isArray(value) && value.every((t) => typeof t?.id === 'number' && typeof t?.name === 'string')
}

export function createOfflineStore(getStorage: () => StorageLike | null, now: () => number = Date.now) {
  // 지운 뒤에 늦게 도착한 응답이 사본을 다시 만들지 않게 막는다.
  let enabled = true

  function safely<T>(run: (storage: StorageLike) => T, fallback: T): T {
    try {
      const storage = getStorage()
      return storage ? run(storage) : fallback
    } catch {
      return fallback
    }
  }

  function ownKeys(storage: StorageLike): string[] {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key?.startsWith(PREFIX)) keys.push(key)
    }
    return keys
  }

  function read<T>(key: string, isValid: (value: unknown) => value is T): Saved<T> | null {
    return safely((storage) => {
      const raw = storage.getItem(key)
      if (!raw) return null
      try {
        const parsed = JSON.parse(raw)
        if (typeof parsed?.savedAt === 'number' && isValid(parsed.data)) {
          return { data: parsed.data as T, savedAt: parsed.savedAt as number }
        }
      } catch {
        // 깨진 사본은 아래에서 지운다.
      }
      storage.removeItem(key)
      return null
    }, null)
  }

  /** 최근에 본 순서(앞이 최신). */
  function readIndex(): number[] {
    return safely((storage) => {
      const ids: unknown = JSON.parse(storage.getItem(INDEX_KEY) ?? '[]')
      return Array.isArray(ids) ? ids.filter((id): id is number => typeof id === 'number') : []
    }, [])
  }

  function writeIndex(ids: number[]): void {
    safely((storage) => storage.setItem(INDEX_KEY, JSON.stringify(ids)), undefined)
  }

  function removeBundle(tripId: number): void {
    safely((storage) => storage.removeItem(bundleKey(tripId)), undefined)
    writeIndex(readIndex().filter((id) => id !== tripId))
  }

  /** 공간이 모자라면 오래 안 본 여행부터 지우고 다시 시도한다. */
  function write(key: string, data: unknown, keepId?: number, savedAt = now()): boolean {
    const value = JSON.stringify({ savedAt, data })
    for (;;) {
      if (safely((storage) => (storage.setItem(key, value), true), false)) return true
      const victim = readIndex().filter((id) => id !== keepId).at(-1)
      if (victim === undefined) return false
      removeBundle(victim)
    }
  }

  function dropMissing(alive: ReadonlySet<number>): void {
    readIndex().filter((id) => !alive.has(id)).forEach(removeBundle)
  }

  function dropOldSchemas(): void {
    safely((storage) => {
      ownKeys(storage)
        .filter((key) => !key.startsWith(SCHEMA))
        .forEach((key) => storage.removeItem(key))
    }, undefined)
  }

  return {
    enable() {
      enabled = true
    },
    clear() {
      enabled = false
      safely((storage) => ownKeys(storage).forEach((key) => storage.removeItem(key)), undefined)
    },
    hasCopy(): boolean {
      return safely((storage) => ownKeys(storage).some((key) => key.startsWith(SCHEMA)), false)
    },
    readTripList: () => read(LIST_KEY, isTripList),
    saveTripList(trips: TripListItem[]): void {
      if (!enabled) return
      dropOldSchemas()
      // 지워진 여행의 묶음은 남기지 않는다.
      dropMissing(new Set(trips.map((t) => t.id)))
      write(LIST_KEY, trips)
    },
    /** 이 여행들만 남긴다. 목록 사본에서도 빼되, 본 시각은 그대로 둔다. */
    keepOnly(tripIds: number[]): void {
      const alive = new Set(tripIds)
      dropMissing(alive)
      const list = read(LIST_KEY, isTripList)
      const left = list?.data.filter((t) => alive.has(t.id))
      if (list && left && left.length < list.data.length) write(LIST_KEY, left, undefined, list.savedAt)
    },
    readBundle(tripId: number): Saved<TripBundle> | null {
      return read(bundleKey(tripId), isBundle)
    },
    saveBundle(bundle: TripBundle): void {
      if (!enabled) return
      const tripId = bundle.trip.id
      // 모르는 버전은 저장하지 않고, 옛 모양 사본도 남기지 않는다.
      if (!isBundle(bundle)) {
        removeBundle(tripId)
        return
      }
      dropOldSchemas()
      const others = readIndex().filter((id) => id !== tripId)
      others.slice(MAX_BUNDLES - 1).forEach(removeBundle)
      writeIndex([tripId, ...others.slice(0, MAX_BUNDLES - 1)])
      if (!write(bundleKey(tripId), bundle, tripId)) removeBundle(tripId)
    },
    removeBundle,
  }
}

export const offlineStore = createOfflineStore(() =>
  typeof localStorage === 'undefined' ? null : localStorage,
)
