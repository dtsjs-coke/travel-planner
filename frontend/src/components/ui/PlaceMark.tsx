import { MARKS, SHAPES, markName } from '../../lib/marks'

interface Props {
  /** `Choice.icon` */
  icon: string | null | undefined
  /** `Choice.color` */
  color: string | null | undefined
  /** px */
  size?: number
  /** 담은 곳: 테두리를 먹색으로 */
  saved?: boolean
  /** 꺼진 종류: 속이 빈 모양 */
  off?: boolean
  /** false면 겉모양만(지도의 작은 표식) */
  glyph?: boolean
}

/** 명소 종류 표식. 색과 겉모양이 함께 종류를 뜻한다. 이름은 곁의 글이나 `title`로 준다. */
export function PlaceMark({ icon, color, size = 24, saved, off, glyph = true }: Props) {
  const mark = MARKS[markName(icon)]
  const shape = SHAPES[mark.shape]
  const [gx, gy, gs] = shape.g
  const fill = color || '#3b4852'
  return (
    <svg className="shrink-0" width={size} height={size} viewBox="-18 -18.5 36 36" aria-hidden="true">
      {off ? (
        <path d={shape.d} fill="#fff" stroke={fill} strokeWidth={3} strokeLinejoin="round" />
      ) : (
        <path
          d={shape.d}
          fill={fill}
          stroke={saved ? '#14181d' : '#fff'}
          strokeWidth={2.5}
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )}
      {glyph && mark.glyph && (
        <g
          transform={`translate(${gx - 12 * gs} ${gy - 12 * gs}) scale(${gs})`}
          fill="none"
          stroke={off ? fill : '#fff'}
          strokeWidth={1.52 / gs}
          strokeLinecap="round"
          strokeLinejoin="round"
          dangerouslySetInnerHTML={{ __html: mark.glyph }}
        />
      )}
    </svg>
  )
}
