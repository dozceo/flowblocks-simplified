/* Icon glyph paths — copied verbatim from the legacy editor's ICONS table (same viewBox 0 0 20
 * 20, same path data) so the native editor's iconography matches muscle memory exactly rather
 * than introducing a second icon language. See src/features/editor/Icon.jsx for the component. */
export const ICONS = {
  orbit: 'M4 10a6 6 0 0 1 10.2-4.2M14.4 4.2l.3 2.5-2.4-.7M16 10a6 6 0 0 1-10.2 4.2M5.6 15.8l-.3-2.5 2.4.7',
  play: 'M6 4.5 15.5 10 6 15.5Z',
  pause: 'M7 4.5v11M13 4.5v11',
  undo: 'M7.5 5.5 4 9l3.5 3.5M4.5 9h7a4.5 4.5 0 0 1 0 9H9',
  redo: 'M12.5 5.5 16 9l-3.5 3.5M15.5 9h-7a4.5 4.5 0 0 0 0 9H11',
  bookmark: 'M6 3.5h8a1 1 0 0 1 1 1V17l-5-3.2L5 17V4.5a1 1 0 0 1 1-1Z',
  compare: 'M7 4v12M13 4v12M4 7l3-3 3 3M10 13l3 3 3-3',
  layout: 'M3.5 4.5h5v4h-5zM11.5 11.5h5v4h-5zM11.5 4.5h5v4h-5zM8.5 6.5h3M14 8.5v3',
  gear: 'M10 12.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6ZM16.2 11.6l1.3 1-1.6 2.8-1.6-.5a6 6 0 0 1-1.6.9L12.4 17H9.2l-.3-1.7a6 6 0 0 1-1.6-.9l-1.6.5-1.6-2.8 1.3-1a6 6 0 0 1 0-1.9l-1.3-1 1.6-2.8 1.6.5a6 6 0 0 1 1.6-.9L9.2 3.3h3.2l.3 1.7a6 6 0 0 1 1.6.9l1.6-.5 1.6 2.8-1.3 1a6 6 0 0 1 0 1.9Z',
  search: 'M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM13.5 13.5 17 17',
  plus: 'M10 4v12M4 10h12',
  sparkle: 'M10 2.5c.6 3.7 2.3 5.4 6 6-3.7.6-5.4 2.3-6 6-.6-3.7-2.3-5.4-6-6 3.7-.6 5.4-2.3 6-6ZM15.5 13.5c.3 1.4.9 2 2.3 2.3-1.4.3-2 .9-2.3 2.3-.3-1.4-.9-2-2.3-2.3 1.4-.3 2-.9 2.3-2.3Z',
  note: 'M5 3.5h10a1 1 0 0 1 1 1v7.5L12 16.5H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM12 16.5V12h4M7 7.5h6M7 10.5h3.5',
  duplicate: 'M7.5 7.5h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM4.5 12.5h-.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 .5.5v.5',
  cube: 'M10 2.8 16.5 6.4v7.2L10 17.2l-6.5-3.6V6.4L10 2.8ZM3.7 6.5 10 10l6.3-3.5M10 10v7',
  more: 'M5 10h.01M10 10h.01M15 10h.01',
  trash: 'M4 5.5h12M8 5.5V4a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v1.5M5.5 5.5l.7 10.6a1 1 0 0 0 1 .9h5.6a1 1 0 0 0 1-.9l.7-10.6',
  chevR: 'M8 5l5 5-5 5', chevL: 'M12 5l-5 5 5 5', chevD: 'M5 8l5 5 5-5',
  x: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  home: 'M3.5 9.5 10 4l6.5 5.5M5.5 8v8h9V8',
  group: 'M3.5 5.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9ZM7 7.5h6M7 10h4',
  arrowUp: 'M10 16V4M5 9l5-5 5 5',
  check: 'M4.5 10.5 8 14l7.5-8',
  enter: 'M6 6.5V4.5a1 1 0 0 1 1-1h8.5a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-2M3 10h8.5M9 7.5l2.5 2.5L9 12.5',
  collapse: 'M7 3.5v3.5H3.5M13 3.5v3.5h3.5M7 16.5V13H3.5M13 16.5V13h3.5',
  expand: 'M3.5 7V3.5H7M16.5 7V3.5H13M3.5 13v3.5H7M16.5 13v3.5H13',
  fit: 'M3.5 7V4.5a1 1 0 0 1 1-1H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13',
  minus: 'M4 10h12',
  code: 'M7 6 3 10l4 4M13 6l4 4-4 4',
  tree: 'M4 4.5h5M4 10h5M4 15.5h5M11.5 4.5h4.5M11.5 10h4.5M11.5 15.5h4.5',
  clock: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 6v4l2.5 2',
  doc: 'M5.5 2.5h6l3.5 3.5v10.5a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1ZM11.5 2.5V6h3.5',
  wand: 'M4 16l8.5-8.5M11 4.5l.6-1.5.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6ZM15.5 9.5l.4-1 .4 1 1 .4-1 .4-.4 1-.4-1-1-.4 1-.4Z',
  link: 'M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9',
  magnet: 'M4 4v6a6 6 0 0 0 12 0V4h-3v6a3 3 0 0 1-6 0V4H4Zm0 0h3M13 4h3',
  scale: 'M3 17l4-4M17 3l-4 4M3 13v4h4M17 7V3h-4M7 3H3v4M13 17h4v-4',
  lock: 'M7 9V6.5a3 3 0 0 1 6 0V9M5.5 9h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1ZM10 12.5v2',
  swap: 'M4 7h11.5M12.5 4l3 3-3 3M16 13H4.5M7.5 10l-3 3 3 3',
  share: 'M10 12.5V3M6.5 6.5 10 3l3.5 3.5M5.5 9.5h-1a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5.5a1 1 0 0 0-1-1h-1',
  upload: 'M10 13V3.5M6.5 7 10 3.5 13.5 7M4 12.5v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3',
  align: 'M3.5 5h13M3.5 9h9M3.5 13h13M3.5 17h7',
  valign: 'M4 4h12M4 16h12M7 10h6',
  // toolbar-only glyphs that were inline paths in the legacy markup
  tbBack: 'M12 5l-5 5 5 5',
  tbSidebar: 'M3.5 5a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 16.5 5v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V5ZM8 3.5v13',
  tbInspector: 'M3.5 5a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 16.5 5v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V5ZM12 3.5v13',
  tbEdit: 'M4 4h4v2H6v2H4V4Zm12 0h-4v2h2v2h2V4ZM4 16h4v-2H6v-2H4v4Zm12 0h-4v-2h2v-2h2v4Z',
  tbG2M: 'M3 4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4ZM13 7l3.5 2v4L13 15l-3.5-2V9L13 7ZM13 11v4M9.5 9l3.5 2 3.5-2',
  tb3d: 'M10 2.8 16.5 6.5v7L10 17.2 3.5 13.5v-7L10 2.8ZM3.5 6.5 10 10.2l6.5-3.7M10 10.2v7',
  tbHelp: 'M3.5 6a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 16.5 6v8a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 14V6ZM6.5 8h.01M9.5 8h.01M12.5 8h.01M7 12h6',
  fontDec: 'M3.5 15.5 8 4.5h1L13.5 15.5m-8.5-4h7M15 11.5h3.5',
  fontInc: 'M3 15.5 7.5 4.5h1L13 15.5m-8.5-4h7M15 11.5h4M17 9.5v4',
  // shape glyphs (node-type icon shown at top-left of every block)
  g_rect: 'M4 5.5h12v9H4z', g_round: 'M6.5 5h7a3.5 3.5 0 0 1 3.5 3.5v3a3.5 3.5 0 0 1-3.5 3.5h-7A3.5 3.5 0 0 1 3 11.5v-3A3.5 3.5 0 0 1 6.5 5Z',
  g_pill: 'M7 5.5h6a4.5 4.5 0 0 1 0 9H7a4.5 4.5 0 0 1 0-9Z', g_circle: 'M10 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z',
  g_diamond: 'M10 3.5 16.5 10 10 16.5 3.5 10 10 3.5Z', g_db: 'M4.5 5.5c0-1.1 2.5-2 5.5-2s5.5.9 5.5 2v9c0 1.1-2.5 2-5.5 2s-5.5-.9-5.5-2v-9ZM4.5 5.5c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2',
  g_hex: 'M6.5 4h7l3.5 6-3.5 6h-7L3 10l3.5-6Z', g_para: 'M6.5 5H17l-3.5 10H3L6.5 5Z', g_sub: 'M3.5 5.5h13v9h-13zM6 5.5v9M14 5.5v9', g_flag: 'M3.5 5h13v10h-13L7 10 3.5 5Z',
  g_trap: 'M6 5h8l3 10H3L6 5Z'
};

/** shape → glyph key, mirrors legacy SHAPE_GLYPH. */
export const SHAPE_GLYPH = {
  rect: 'g_rect', round: 'g_round', stadium: 'g_pill', subroutine: 'g_sub', cylinder: 'g_db',
  circle: 'g_circle', dcircle: 'g_circle', diamond: 'g_diamond', hexagon: 'g_hex',
  parallelogram: 'g_para', parallelogram_alt: 'g_para', trapezoid: 'g_trap', trapezoid_alt: 'g_trap', asymmetric: 'g_flag'
};
export const SHAPE_LABEL = {
  rect: 'Rectangle', round: 'Rounded', stadium: 'Stadium', subroutine: 'Subroutine', cylinder: 'Database',
  circle: 'Circle', dcircle: 'Double circle', diamond: 'Decision', hexagon: 'Hexagon',
  parallelogram: 'Input / output', parallelogram_alt: 'Input / output (alt)', trapezoid: 'Trapezoid', trapezoid_alt: 'Trapezoid (alt)', asymmetric: 'Flag'
};
