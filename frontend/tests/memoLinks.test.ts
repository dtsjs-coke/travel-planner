import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memoParts } from '../src/lib/memoLinks.ts'

function links(text: string) {
  const parts = memoParts(text)
  assert.equal(parts.map((p) => p.text).join(''), text)
  return parts.filter((p) => p.href)
}

test('여행 메모의 여러 주소와 줄바꿈, 지도 검색어, 문장 부호를 보존한다', () => {
  const map = 'https://maps.app.goo.gl/AbC?g_st=ic&key=2#spot'
  const text = `아침 9시 출발\n지도(${map}).\n예약은 www.example.com/ticket, 문의는 HTTP://example.com!`
  assert.deepEqual(links(text), [
    { text: map, href: map },
    { text: 'www.example.com/ticket', href: 'https://www.example.com/ticket' },
    { text: 'HTTP://example.com', href: 'http://example.com/' },
  ])
})

test('주소 안의 괄호와 한글은 남기고 주소를 감싼 괄호만 뺀다', () => {
  const url = 'https://example.com/서울(역)'
  assert.deepEqual(links(`참고 [${url}].`), [{ text: url, href: new URL(url).href }])
  assert.deepEqual(links(`지도：${url}。`), [{ text: url, href: new URL(url).href }])
})

test('웹 주소가 아닌 글과 잘못된 주소, 사용자 정보가 포함된 주소는 링크로 만들지 않는다', () => {
  for (const text of ['', '기차표 챙기기', 'javascript:alert(1) data:text/html,test file:///tmp/a', '<img src=x>', 'https:// https://[invalid', 'https://abc@example.com', 'a@www.example.com']) {
    assert.deepEqual(links(text), [])
  }
})
