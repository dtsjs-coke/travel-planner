/**
 * 그림 데이터(샘플의 ICONS, SHAPES, MARKS를 그대로 옮긴 것). 이름은 DB의 `Choice.icon`이 가리키므로 바꾸지 않는다.
 * 값은 SVG 안쪽 마크업인 고정 상수다. 사용자 입력을 넣지 않는다.
 */

/** 24칸 선 그림. `<Icon name="..."/>`로 쓴다. */
export const ICONS = {
  back:'<path d="M15 5l-7 7 7 7"/>', right:'<path d="M9 5l7 7-7 7"/>', up:'<path d="M5 15l7-7 7 7"/>', down:'<path d="M5 9l7 7 7-7"/>',
  close:'<path d="M6 6l12 12M18 6L6 18"/>', plus:'<path d="M12 5v14M5 12h14"/>', minus:'<path d="M5 12h14"/>', check:'<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  more:'<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.200"/>', dots:'<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>',
  nav:'<path d="M21 3L3 10.500l7.500 3 3 7.500z"/>', route:'<circle cx="6" cy="5" r="2.200"/><circle cx="6" cy="19" r="2.200"/><path d="M6 7.200v9.600M11.500 5H20M11.500 12H20M11.500 19H20"/>',
  map:'<path d="M12 21c-4.500-5-6.500-8-6.500-11a6.500 6.500 0 0 1 13 0c0 3-2 6-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>',
  prep:'<path d="M4 6l1.500 1.500L8 5M4 12.500L5.500 14 8 11.500M4 19l1.500 1.500L8 18M12 6.500h8M12 13h8M12 19.500h8"/>',
  receipt:'<path d="M5 3h14v18l-2.500-1.800L14 21l-2-1.800L10 21l-2.500-1.800L5 21zM9 8h6M9 12h6"/>',
  search:'<circle cx="11" cy="11" r="6.500"/><path d="M16 16l5 5"/>', star:'<path d="M12 2.800l2.800 5.900 6.400.8-4.700 4.500 1.200 6.400L12 17.200l-5.700 3.200 1.200-6.400L2.800 9.500l6.400-.8z"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  cal:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>', edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a2 2 0 0 0-2 2v9"/>', trash:'<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13"/>',
  sort:'<path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"/>', tool:'<path d="M14 7a4 4 0 0 1 5-4l-3 3 2 2 3-3a4 4 0 0 1-5 5l-9 9-3-3 9-9z"/>',
  mark:'<path d="M6.500 3.500h11v17L12 16.500l-5.500 4z"/>', pin:'<path d="M9 3h6l-1 7 3.500 3.500h-11L10 10zM12 13.500V21"/>', people:'<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.5-4 3-6 6.500-6s6 2 6.500 6M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2 .8 3.200 2.600 3.500 5.500"/>',
  ticket:'<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM14.500 6v2M14.500 11v2M14.500 16v2"/>',
  train:'<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 14.200h.01M15 14.200h.01M8.500 17L6 21M15.500 17l2.500 4M12 3v8"/>',
  bowl:'<path d="M3 11h18a9 9 0 0 1-5.500 8.300V21h-7v-1.700A9 9 0 0 1 3 11zM14 8l5-5M10 8l4-5"/>', cup:'<path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10.500h2a2.500 2.500 0 0 1 0 5h-2M8 3v2.500M12.500 3v2.500"/>',
  beer:'<path d="M5 8h11v12H5zM16 11h2.500a1.500 1.500 0 0 1 1.500 1.500v3a1.500 1.500 0 0 1-1.500 1.500H16M9 12v4M12.500 12v4M5 8a3 3 0 0 1 3-4 3.500 3.500 0 0 1 6 .5A2.500 2.500 0 0 1 16 8"/>',
  bed:'<path d="M3 19V6M3 15h18v4M21 15v-2.500a3 3 0 0 0-3-3h-7V15M6.800 11.500h.01"/>', flag:'<path d="M6 21V4M6 4h12l-3 4 3 4H6"/>', bag:'<path d="M5 8h14l1 12H4zM8.500 10.500V7a3.500 3.500 0 0 1 7 0v3.500"/>',
  warn:'<path d="M12 4l9 16H3zM12 10v4.500M12 17.300h.01"/>', note:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/>', eye:'<path d="M2.500 12C5 7.500 8 5.500 12 5.500s7 2 9.500 6.500c-2.500 4.500-5.500 6.500-9.500 6.500S5 16.500 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  reply:'<path d="M20 5H4v11h4v4l5-4h7z"/>', grip:'<path d="M5 9h14M5 15h14"/>', fit:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', refresh:'<path d="M20 11a8 8 0 1 0-1.500 5.500M20 5v6h-6"/>', lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', ai:'<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  // 이동수단
  walk:'<circle cx="13" cy="4" r="2"/><path d="m6 12 3-3 3-1 3 4 4 1m-7-5-2 7 5 3 1 4m-6-7-2 4-4 2"/>',
  bus:'<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M3 12h18M8 5v7m8-7v7M6 18v2m12-2v2M6 15h1m10 0h1"/>',
  taxi:'<path d="M9 7V4h6v3M5 12l2-5h10l2 5M3 17v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3H3zm2 0v3m14-3v3M6 15h1m10 0h1"/>',
  car:'<path d="m5 11 2-5h10l2 5M3 17v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4H3zm2 0v3m14-3v3M6 14h1m10 0h1"/>',
  flight:'<path d="M10 20v-4l-7-4V9l7 2V5a2 2 0 0 1 4 0v6l7-2v3l-7 4v4l2 1v1l-4-1-4 1v-1z"/>',
  ferry:'<path d="M6 11V6h12v5M12 6V3m0 7 9 3-3 5H6l-3-5zm0 0v8M3 21c2 0 2-1 4-1s3 1 5 1 3-1 5-1 2 1 4 1"/>',
} as const

export type IconName = keyof typeof ICONS

/** 표식 겉모양(가운데 0,0). `g`는 안쪽 그림의 [x, y, 배율] */
export const SHAPES = {
  house:   {d:"M0-15 14-4V13H-14V-4Z", g:[0,2,.62]},
  square:  {d:"M-12.5-12.5H12.5V12.5H-12.5Z", g:[0,0,.7]},
  circle:  {d:"M0-14A14 14 0 1 1 0 14 14 14 0 1 1 0-14Z", g:[0,0,.7]},
  triangle:{d:"M0-15 16 12.5H-16Z", g:[0,4,.52]},
  drop:    {d:"M0-17C5-9.5 12.5-4 12.5 3.500A12.500 12.500 0 0 1-12.500 3.500C-12.500-4-5-9.500 0-17Z", g:[0,3.500,.6]},
  diamond: {d:"M0-17 17 0 0 17-17 0Z", g:[0,0,.62]},
  octagon: {d:"M-5.500-13H5.500L13-5.500V5.500L5.500 13H-5.500L-13 5.500V-5.500Z", g:[0,0,.62]},
  hexagon: {d:"M-8-14H8L16 0 8 14H-8L-16 0Z", g:[0,0,.7]},
  shield:  {d:"M-13-13H13V1C13 8 7 13 0 16-7 13-13 8-13 1Z", g:[0,-.5,.66]},
  arch:    {d:"M-13 13V-1A13 13 0 0 1 13-1V13Z", g:[0,.5,.66]},
  cross:   {d:"M-6-15H6V-6H15V6H6V15H-6V6H-15V-6H-6Z", g:[0,0,.58]},
  ticket:  {d:"M-15-11H15V-4A4 4 0 0 0 15 4V11H-15V4A4 4 0 0 0-15-4Z", g:[0,0,.66]},
  heart:   {d:"M0 14C-8 8-15 3-15-4.500A7.800 7.800 0 0 1 0-8.500 7.800 7.800 0 0 1 15-4.500C15 3 8 8 0 14Z", g:[0,0,0]}
} as const

/** 종류 표식 = 겉모양 + 안쪽 그림(24칸 기준) */
export const MARKS = {
  gate:  {shape:"house",   glyph:'<path d="M3 7h18M6 7v13M18 7v13M6 12h12"/>'},
  frame: {shape:"square",  glyph:'<path d="M3 5h18v14H3zM6.500 16l4-5 3 3.500 2-2 2.500 3.500"/>'},
  tree:  {shape:"circle",  glyph:'<path d="M12 21v-8M12 15.500a5.800 5.800 0 0 0 4.300-9.700 5 5 0 0 0-8.600 0A5.800 5.800 0 0 0 12 15.500z"/>'},
  basket:{shape:"triangle",glyph:'<path d="M3 10h18l-2.500 10h-13zM8 10l3-6M16 10l-3-6"/>'},
  wave:  {shape:"drop",    glyph:'<path d="M2 9c3-3 5-3 7 0s4 3 7 0 5-3 6-1M2 17c3-3 5-3 7 0s4 3 7 0 5-3 6-1"/>'},
  tower: {shape:"diamond", glyph:'<path d="M12 2v5M8 21l3-14h2l3 14M9 15h6M7 21h10"/>'},
  dot:   {shape:"octagon", glyph:'<path d="M6 12h.01M12 12h.01M18 12h.01"/>'},
  bed:   {shape:"hexagon", glyph:'<path d="M3 19V6M3 15h18v4M21 15v-2.500a3 3 0 0 0-3-3h-7V15M6.800 11.500h.01"/>'},
  spoon: {shape:"shield",  glyph:'<path d="M7 3v5a2.500 2.500 0 0 0 5 0V3M9.500 3v18M17 21v-7M17 14c-3 0-3-11 0-11z"/>'},
  cup:   {shape:"arch",    glyph:'<path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10.500h2a2.500 2.500 0 0 1 0 5h-2M8 3v2.500M12.500 3v2.500"/>'},
  bag:   {shape:"cross",   glyph:'<path d="M4 9h16l-1.500 11h-13zM8.500 9V7a3.500 3.500 0 0 1 7 0v2"/>'},
  camera:{shape:"ticket",  glyph:'<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.200"/>'},
  heart: {shape:"heart",   glyph:""}
} as const satisfies Record<string, { shape: keyof typeof SHAPES; glyph: string }>

export type MarkName = keyof typeof MARKS

/** 모르는 이름이 오면 `dot`으로 그린다. */
export function markName(icon: string | null | undefined): MarkName {
  return icon && Object.hasOwn(MARKS, icon) ? (icon as MarkName) : 'dot'
}

/** 모르는 이름이 오면 `dots`로 그린다. */
export function iconName(icon: string | null | undefined): IconName {
  return icon && Object.hasOwn(ICONS, icon) ? (icon as IconName) : 'dots'
}
