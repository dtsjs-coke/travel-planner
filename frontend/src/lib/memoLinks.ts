/** 주소 밖의 문장 부호는 본문으로 남긴다. 위키 주소나 지도 좌표의 짝이 맞는 괄호는 보존한다. */
function trimLink(raw: string): string {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{', '）': '（' }
  let value = raw.replace(/[.,!?;:…。，、！？]+$/u, '')
  while (value) {
    const end = value.at(-1)!
    const start = pairs[end]
    if (!start || value.split(end).length <= value.split(start).length) break
    value = value.slice(0, -1).replace(/[.,!?;:…。，、！？]+$/u, '')
  }
  return value
}

/** 원문은 그대로 저장하고, 보기 화면에서만 웹 주소를 나눈다. */
export function memoParts(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = []
  let cursor = 0
  for (const match of text.matchAll(/(?<![a-z0-9_@/])(?:https?:\/\/|www\.)[^\s<>"'`“”‘’「」『』]+/gi)) {
    const label = trimLink(match[0])
    const href = /^www\./i.test(label) ? `https://${label}` : label
    let url: URL
    try {
      url = new URL(href)
    } catch {
      continue
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index) })
    parts.push({ text: label, href: url.href })
    cursor = match.index + label.length
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}
