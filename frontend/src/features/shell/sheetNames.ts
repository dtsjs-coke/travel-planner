/** 7장의 시트 이름. 값은 아직 만들지 않은 시트의 임시 제목이다. */
export const SHEET_TITLES = {
  // 7.1 설정과 여행 (1-가)
  who: '이 기기는 누가 쓰나요?',
  settings: '설정',
  menu: '여행 메뉴',
  confirm: '이 여행을 지울까요?',
  edit: '이름과 날짜 고치기',
  shrink: '빠지는 날에 장소가 있어요',
  people: '함께 가는 사람',
  person: '이름 고치기',
  persongone: '목록에서 지울까요?',
  same: '예전에 함께 간 사람인가요?',
  ai: '어떤 여행이 좋아요?',
  viewcode: '공유용 코드',
  // 7.2 일정과 장소 (1-나)
  stop: '장소',
  archive: '일정 보관함',
  stopedit: '장소 수정',
  stopfix: '장소 고치기',
  add: '장소 추가',
  sort: '가까운 순서로 놓기',
  putday: '며칠째에 갈까요?',
  leg: '경로 정보',
  legedit: '이동수단 수정',
  memo: '메모',
  memoedit: '메모 수정',
  // 7.3 주변 찾기와 종류 (1-다)
  reg: '직접 등록',
  cands: '어느 곳인가요?',
  kind: '새 종류',
  'kind-edit': '종류 고치기',
  kinds: '종류 고치기',
  kindgone: '종류를 지울까요?',
  // 7.4 준비 (1-라)
  note: '정보 올리기',
  tips: '여행 팁과 메모',
  task: '담당과 기한',
  // 7.5 지출 (1-마)
  spend: '지출 적기',
  linkexpense: '기존 지출 연결',
  choices: '고르는 목록 고치기',
  // 7.6 여행 도구 (2단계)
  tools: '여행 도구',
  fx: '환율 계산',
  unit: '단위 바꾸기',
  talk: '회화 카드',
  sos: '긴급 연락처',
  weather: '날씨와 시차',
  translate: 'AI 번역',
} as const

export type SheetName = keyof typeof SHEET_TITLES
