import type { IconName } from '../../lib/marks'
import type { NoteKind } from '../../types/models'

export const NOTE_KINDS: { kind: NoteKind; name: string; icon: IconName }[] = [
  { kind: 'booking', name: '예약', icon: 'ticket' },
  { kind: 'transport', name: '교통', icon: 'train' },
  { kind: 'food', name: '맛집', icon: 'bowl' },
  { kind: 'caution', name: '주의할 점', icon: 'warn' },
  { kind: 'other', name: '기타', icon: 'note' },
]
