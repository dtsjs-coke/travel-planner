/** 조사와 글자 수 자르기. */

function batchim(word: string): number {
  const c = word.trim().slice(-1)
  const k = c.charCodeAt(0) - 0xac00
  if (k >= 0 && k < 11172) return k % 28
  return /[013678lmn]/i.test(c) ? 1 : 0
}

/** `josa('희경', '이', '가')` -> "이". 앞말에 받침이 있으면 `withBatchim`. */
export function josa(word: string, withBatchim: string, without: string): string {
  return batchim(word) ? withBatchim : without
}

/** "로" 또는 "으로" */
export function ro(word: string): string {
  const b = batchim(word)
  return b && b !== 8 ? '으로' : '로'
}

/** 문장이나 이름판에 이름을 넣을 때는 CSS 말줄임이 아니라 글자 수로 자른다(이름판 10, 문장 14). */
export function cut(text: string, max = 14): string {
  const chars = [...text]
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : text
}
