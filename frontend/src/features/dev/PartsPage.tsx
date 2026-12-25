/** 개발 서버 전용: 5장의 부품 모음. 주소 `/dev/parts`. 묶음 담당이 쓰는 법을 보는 곳이기도 하다. */
import { useState, type ReactNode } from 'react'
import { Button, IconButton, TextButton } from '../../components/ui/Button'
import { Chip, ChipRow, Segmented, Swatches } from '../../components/ui/Chip'
import { TextAreaField, TextField } from '../../components/ui/Field'
import { Icon, Star } from '../../components/ui/Icon'
import { Dock } from '../../components/ui/Layout'
import { PlaceMark } from '../../components/ui/PlaceMark'
import { MiniRoute, RouteLine } from '../../components/ui/RouteLine'
import { Empty, Gap, Row, Rows } from '../../components/ui/Row'
import { ConfirmSheet, Sheet } from '../../components/ui/Sheet'
import { DuoSign, PaySign, StationSign } from '../../components/ui/StationSign'
import { Banner, Loading, Problem, SaveState } from '../../components/ui/Status'
import { Leg, StopList, StopRow } from '../../components/ui/Stops'
import { DayNo, PersonTag } from '../../components/ui/Tags'
import { Ticket } from '../../components/ui/Ticket'
import { CheckRow, SwitchRow } from '../../components/ui/Toggle'
import { useNotify } from '../../hooks/useNotify'
import { dayColor } from '../../lib/dayColors'
import { ICONS, MARKS, type IconName } from '../../lib/marks'

const DAYS = ['2027-01-15', '2027-01-16', '2027-01-17', '2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21'].map((date) => ({ date }))

function Part({ name, children, bleed }: { name: string; children: ReactNode; bleed?: boolean }) {
  return (
    <>
      <section className={bleed ? 'py-4' : 'px-5 py-4'}>
        <h2 className={bleed ? 'mb-2 px-5 text-16 font-bold' : 'mb-2 text-16 font-bold'}>{name}</h2>
        {children}
      </section>
      <Gap />
    </>
  )
}

export default function PartsPage() {
  const { say, show } = useNotify()
  const [day, setDay] = useState(1)
  const [chip, setChip] = useState('a')
  const [seg, setSeg] = useState<'a' | 'b'>('a')
  const [on, setOn] = useState(true)
  const [color, setColor] = useState('#c2187e')
  const [sheet, setSheet] = useState<'none' | 'sheet' | 'confirm'>('none')
  const [text, setText] = useState('')

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-140 pb-40">
        <Part name="단추">
          <div className="flex flex-col gap-2">
            <Button>보통</Button>
            <Button variant="primary" big icon="nav">주 단추</Button>
            <Button variant="danger" icon="trash">지우기</Button>
            <Button locked onClick={() => say('서버가 깨어나는 중이라 아직 고칠 수 없어요. 1분쯤 뒤에 다시 눌러 주세요.')}>잠긴 단추</Button>
            <Button variant="primary" busy>저장하는 중</Button>
            <div className="flex flex-wrap items-center gap-2">
              <TextButton>글자 단추</TextButton>
              <TextButton danger>지우기</TextButton>
              <IconButton icon="more" label="더보기" />
              <SaveState status="saved" />
              <SaveState status="failed" onRetry={() => {}} />
            </div>
          </div>
        </Part>
        <Part name="칩과 전환">
          <ChipRow label="하나 고르기">
            {['a', 'b', 'c'].map((v) => <Chip key={v} pressed={chip === v} onClick={() => setChip(v)}>{v === 'a' ? '신용카드' : v === 'b' ? '현금' : '체크카드'}</Chip>)}
          </ChipRow>
          <div className="mt-2" />
          <ChipRow scroll label="빠른 내용">{['점심', '편의점', '지하철', '카페', '저녁', '여행자보험'].map((v) => <Chip key={v}>{v}</Chip>)}</ChipRow>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip kind="toggle" pressed={on} onClick={() => setOn(!on)}>켜고 끄기</Chip>
            <Chip kind="filter" pressed={seg === 'a'}>거르기</Chip>
            <Chip kind="filter" pressed={false}>거르기</Chip>
          </div>
          <Segmented className="mt-3" label="전환" value={seg} onChange={setSeg} options={[{ value: 'a', label: '내 일정' }, { value: 'b', label: '주변 찾기' }]} />
          <div className="mt-3">
            <Swatches label="색" value={color} onChange={setColor} options={[['#c2187e', '분홍'], ['#5a6600', '올리브'], ['#7d6e57', '모래'], ['#0b4f3a', '진초록'], ['#7b1e4b', '자주'], ['#3b4852', '먹색']].map(([v, name]) => ({ value: v, name, color: v }))} />
          </div>
        </Part>
        <Part name="줄, 체크, 스위치" bleed>
          <Rows>
            <Row icon="route" title="오늘 일정" sub="5곳 중 2곳 다녀왔어요" />
            <Row icon="receipt" title="지출 적기" sub="오늘 적은 지출이 없어요" end={<Icon name="plus" size={20} />} />
            <CheckRow checked={on} onChange={setOn}>여권</CheckRow>
            <CheckRow checked={!on} onChange={(v) => setOn(!v)}>충전기와 보조배터리를 한 가방에 챙기기</CheckRow>
            <SwitchRow title="가까운 순서로 놓기" sub="순서 바꾸기 화면에 단추가 나와요" checked={on} onChange={setOn} />
          </Rows>
        </Part>
        <Part name="입력 칸">
          <TextField label="장소 이름" placeholder="예: 도톤보리" value={text} onChange={(e) => setText(e.target.value)} />
          <TextField label="틀린 칸" defaultValue="abc" error="숫자를 적어 주세요." />
          <TextAreaField label="메모" placeholder="여러 줄" />
          <TextField label="못 쓰는 칸" disabled defaultValue="잠김" />
        </Part>
        <Part name="날짜 노선" bleed>
          <RouteLine showAll days={DAYS} selected={day} onSelect={setDay} />
          <div className="px-5"><MiniRoute days={4} /><MiniRoute days={30} /></div>
        </Part>
        <Part name="역 이름판">
          <StationSign name="구로몬 시장" color={dayColor(1)} left="신세카이" right="도톤보리 글리코상 앞" />
          <div className="mt-6"><DuoSign left="희경" right="재승" title="여행일정" moving /></div>
          <div className="mt-6"><PaySign from="재승" to="희경" amount="20,821원" /></div>
          <div className="mt-3"><PaySign from="재승" to="희경" amount="1,234,567,890원" /></div>
        </Part>
        <Part name="일정 줄" bleed>
          <StopList color={dayColor(1)}>
            <StopRow first no={1} name="오사카성" sub="유적지" visited />
            <Leg walk>걸어서 약 9분, 670m</Leg>
            <StopRow no={2} name="구로몬 시장" sub="시장, 점심은 여기서" next must time="12:00" />
            <Leg>대중교통 약 3.2km</Leg>
            <StopRow last no={3} name="아주 긴 이름의 장소 이름이 두 줄까지 보이고 넘치면 말줄임이 되는지 확인하는 곳" sub="명소" />
          </StopList>
        </Part>
        <Part name="승차권, 이름표, 표식">
          <Ticket date="1/15 금" time="09:05" code="ABC123456789" onCopy={() => say('복사했어요')} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <PersonTag name="희경" me /><PersonTag name="재승" /><PersonTag />
            <DayNo no={1} color={dayColor(0)} /><Star /><Star on={false} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.keys(MARKS).map((m, i) => <PlaceMark key={m} icon={m} color={dayColor(i)} size={32} />)}
            <PlaceMark icon="gate" color="#7a3b12" size={32} off /><PlaceMark icon="gate" color="#7a3b12" size={32} saved /><PlaceMark icon="없는것" color="#3b4852" size={32} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">{(Object.keys(ICONS) as IconName[]).map((n) => <Icon key={n} name={n} />)}</div>
        </Part>
        <Part name="띠, 빈 화면, 기다림" bleed>
          <Banner tone="strong">인터넷이 끊겼어요. 오늘 13:05에 본 내용이고, 보기만 할 수 있어요.</Banner>
          <Banner busy>서버를 깨우는 중이에요. 오늘 13:05에 본 내용을 먼저 보여 드려요.</Banner>
          <Banner action={<TextButton>다시 연결하기</TextButton>}>서버에 연결하지 못했어요. 어제 22:10에 본 내용이에요.</Banner>
          <Empty title="아직 정한 곳이 없어요" action={<Button icon="search">주변 명소 둘러보기</Button>}>가고 싶은 곳을 하나만 넣어도 돼요.</Empty>
          <div className="flex h-40 flex-col"><Loading /></div>
          <div className="flex h-56 flex-col"><Problem title="여행을 불러오지 못했어요" actions={<Button variant="primary" icon="refresh">다시 불러오기</Button>}>적어 둔 내용은 서버에 그대로 있어요.</Problem></div>
        </Part>
        <Part name="시트와 알림">
          <div className="flex flex-col gap-2">
            <Button onClick={() => setSheet('sheet')}>시트 열기</Button>
            <Button onClick={() => setSheet('confirm')}>확인창 열기</Button>
            <Button onClick={() => say('저장했어요')}>짧은 알림</Button>
            <Button onClick={() => show({ text: '도톤보리, 다녀왔어요', undo: () => true })}>되돌리기 알림</Button>
          </div>
        </Part>
        <Dock label="장소 추가" onClick={() => say('장소 추가')} />
      </div>

      {sheet === 'sheet' && (
        <Sheet title="지출 적기" sub="오늘, 2일차" onClose={() => setSheet('none')} onSubmit={() => say('저장하지 못했어요. 적은 내용은 그대로 있으니 다시 눌러 주세요.')}
          footer={<><Button>저장하고 하나 더</Button><Button type="submit" variant="primary">저장</Button></>}>
          <TextField label="무엇에 썼나요?" />
          <TextAreaField label="메모" />
          <Button className="mt-4" wide onClick={() => setSheet('confirm')}>확인창으로</Button>
        </Sheet>
      )}
      {sheet === 'confirm' && (
        <ConfirmSheet danger title="이 여행을 지울까요?" confirmLabel="지우기" onClose={() => setSheet('none')} onConfirm={() => setSheet('none')}>
          <p>지운 여행은 바로 되돌릴 수 있어요.</p>
        </ConfirmSheet>
      )}
    </div>
  )
}
