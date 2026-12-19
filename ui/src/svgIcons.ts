/**
 * Built-in line icons for buttons (24×24, stroke = currentColor). The layout stores only
 * the name, so names must stay stable; the markup is trusted, bundled content.
 * Some shapes are taken from or based on Feather (MIT, Cole Bemis) and Lucide (ISC); their
 * notices are in licenses/texts and THIRD-PARTY-LICENSES.txt.
 */

const dot = (cx: number, cy: number, r = 1.5) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;
const FILL = 'fill="currentColor"';
const CLOUD = 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z';
const SMALL_CLOUD = `<path transform="translate(1.8 -2) scale(.85)" d="${CLOUD}"/>`;
const SLASH = '<path d="M3 3l18 18"/>';

/** Cog wheel with `n` trapezoid teeth. */
function gear(n: number, outer: number, inner: number) {
  const step = (Math.PI * 2) / n;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    for (const [r, f] of [
      [inner, -0.27],
      [outer, -0.16],
      [outer, 0.16],
      [inner, 0.27],
    ]) {
      const a = (i + f) * step - Math.PI / 2;
      pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`);
    }
  }
  return `<path d="M${pts.join('L')}z"/>`;
}

const SPEAKER = `<path d="M4 9h3l5-4v14l-5-4H4z" ${FILL}/>`;
// Sound waves around the speaker, same center, so louder levels only add waves outside.
const WAVE_1 = 'M15.2 8.8a4.5 4.5 0 0 1 0 6.4';
const WAVE_2 = 'M17.3 6.7a7.5 7.5 0 0 1 0 10.6';
const WAVE_3 = 'M19.4 4.6a10.5 10.5 0 0 1 0 14.8';
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const MIC = '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8"/>';
const BELL = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/>';
const VIDEO = '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/>';
const SEARCH = '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>';
const FILE = '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>';
const CLIPBOARD = '<rect x="5" y="4" width="14" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/>';
const CIRCLE = '<circle cx="12" cy="12" r="10"/>';
/** Round push button seen from above: cap, its side, the base with its edge. Thinner lines than the
 * other icons, since they lie close together. */
const pushButton = (filled: boolean) =>
  `<g stroke-width="1.5"><path d="M4.5 7.6v3c0 2.8 3.4 5.1 7.5 5.1s7.5-2.3 7.5-5.1v-3"${filled ? ' fill="currentColor" fill-opacity=".45"' : ''}/>` +
  `<ellipse cx="12" cy="7.6" rx="7.5" ry="5.1"${filled ? ` ${FILL}` : ''}/>` +
  '<path d="M3.7 8.2A10.4 7 0 1 0 20.3 8.2M1.6 12.8v1.7c0 3.9 4.7 7 10.4 7s10.4-3.1 10.4-7v-1.7"/></g>';
const SHIELD = '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>';
const LOCK_BODY = '<rect x="4" y="11" width="16" height="10" rx="2"/>';

/** Capital letters as single strokes, cap height 3 to 21, so a button shows one big letter. */
const LETTERS: Record<string, string> = {
  a: '<path d="M5 21L12 3l7 18M7.8 14.5h8.4"/>',
  b: '<path d="M7 3v18h6.5a4.5 4.5 0 0 0 0-9H7m0-9h5.5a4.5 4.5 0 0 1 0 9"/>',
  c: '<path d="M18 5.6A8 9 0 1 0 18 18.4"/>',
  d: '<path d="M6 3h5a8 9 0 0 1 0 18H6z"/>',
  e: '<path d="M18 3H7v18h11M7 12h9"/>',
  f: '<path d="M18 3H7v18M7 12h9"/>',
  g: '<path d="M18 5.6A8 9 0 1 0 20 12.5h-7"/>',
  h: '<path d="M6 3v18M18 3v18M6 12h12"/>',
  i: '<path d="M12 3v18M8 3h8M8 21h8"/>',
  j: '<path d="M17 3v12a5.5 5.5 0 0 1-11 0"/>',
  k: '<path d="M7 3v18M18 3L7 14M10.5 10.5L18 21"/>',
  l: '<path d="M7 3v18h11"/>',
  m: '<path d="M5 21V3l7 10 7-10v18"/>',
  n: '<path d="M6 21V3l12 18V3"/>',
  o: '<ellipse cx="12" cy="12" rx="8" ry="9"/>',
  p: '<path d="M7 21V3h6a4.75 4.75 0 0 1 0 9.5H7"/>',
  q: '<ellipse cx="12" cy="12" rx="8" ry="9"/><path d="M14 16l5.5 5.5"/>',
  r: '<path d="M7 21V3h6a4.75 4.75 0 0 1 0 9.5H7M12.5 12.5L18 21"/>',
  s: '<path d="M17.5 6.2C16.5 4.3 14.6 3 12 3 8.7 3 6.5 4.9 6.5 7.5c0 5.5 11 3.5 11 9 0 2.7-2.3 4.5-5.5 4.5-2.7 0-4.8-1.3-5.8-3.3"/>',
  t: '<path d="M5 3h14M12 3v18"/>',
  u: '<path d="M6 3v12a6 6 0 0 0 12 0V3"/>',
  v: '<path d="M5 3l7 18 7-18"/>',
  w: '<path d="M3 3l4 18 5-13 5 13 4-18"/>',
  x: '<path d="M5 3l14 18M19 3L5 21"/>',
  y: '<path d="M5 3l7 9 7-9M12 12v9"/>',
  z: '<path d="M5 3h14L5 21h14"/>',
};

export const SVG_CATEGORIES = ['Media', 'Audio', 'System', 'Files', 'Communication', 'Gaming', 'Productivity', 'Creative', 'Home & weather', 'Arrows', 'Letters', 'Signs', 'Fun'] as const;
type Category = (typeof SVG_CATEGORIES)[number];

const LIST: [Category, string, string][] = [
  // Media
  ['Media', 'play', `<path d="M7 4.5v15l12-7.5z" ${FILL}/>`],
  ['Media', 'pause', `<rect x="6" y="4.5" width="4" height="15" rx="1" ${FILL}/><rect x="14" y="4.5" width="4" height="15" rx="1" ${FILL}/>`],
  ['Media', 'play-pause', `<path d="M3 5v14l9-7z" ${FILL}/><path d="M16 5v14M21 5v14"/>`],
  ['Media', 'stop', `<rect x="5" y="5" width="14" height="14" rx="2" ${FILL}/>`],
  ['Media', 'next', `<path d="M5 5v14l10-7z" ${FILL}/><path d="M19 5v14"/>`],
  ['Media', 'previous', `<path d="M19 5v14L9 12z" ${FILL}/><path d="M5 5v14"/>`],
  ['Media', 'fast-forward', `<path d="M3 6v12l8-6zM13 6v12l8-6z" ${FILL}/>`],
  ['Media', 'rewind', `<path d="M21 6v12l-8-6zM11 6v12l-8-6z" ${FILL}/>`],
  ['Media', 'skip-forward', `<path d="M2 6v12l7.5-6zM10.5 6v12l7.5-6z" ${FILL}/><path d="M21 6v12"/>`],
  ['Media', 'skip-back', `<path d="M22 6v12l-7.5-6zM13.5 6v12L6 12z" ${FILL}/><path d="M3 6v12"/>`],
  ['Media', 'record', `<circle cx="12" cy="12" r="7" ${FILL}/>`],
  ['Media', 'eject', `<path d="M12 5l7 8H5z" ${FILL}/><path d="M5 18h14"/>`],
  ['Media', 'shuffle', '<path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 4.8C14.3 16 15.5 17 17.5 17H21M3 17h3.5c1.3 0 2.3-.5 3.1-1.3M14.4 8.3C15.2 7.5 16.2 7 17.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3"/>'],
  ['Media', 'repeat', '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'],
  ['Media', 'music', '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'],
  ['Media', 'playlist', '<path d="M3 6h12M3 12h12M3 18h7"/><path d="M19 18V8l3-1"/><circle cx="16.5" cy="18" r="2.5"/>'],
  ['Media', 'vinyl', '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6a6 6 0 0 0-6 6M18 12a6 6 0 0 1-6 6"/>'],
  ['Media', 'radio', '<rect x="2" y="8" width="20" height="13" rx="2"/><path d="M6 8l11-5"/><circle cx="16" cy="14.5" r="3"/><path d="M5 12h4M5 15h4M5 18h4"/>'],
  ['Media', 'video', VIDEO],
  ['Media', 'video-off', VIDEO + SLASH],
  ['Media', 'film', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>'],
  ['Media', 'clapperboard', '<rect x="3" y="9" width="18" height="12" rx="1.5"/><path d="M3 9l2-5h14l2 5M9 4L7.5 9M14 4l-1.5 5M19 4l-1.5 5"/>'],
  ['Media', 'tv', '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M7 2l5 5 5-5"/>'],
  ['Media', 'cast', '<path d="M2 16a5 5 0 0 1 5 5M2 12a9 9 0 0 1 9 9M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 20.5h0"/>'],
  ['Media', 'broadcast', '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>'],

  // Audio
  ['Audio', 'volume-high', SPEAKER + `<path d="${WAVE_1}${WAVE_2}${WAVE_3}"/>`],
  ['Audio', 'volume-mid', SPEAKER + `<path d="${WAVE_1}${WAVE_2}"/>`],
  ['Audio', 'volume-low', SPEAKER + `<path d="${WAVE_1}"/>`],
  ['Audio', 'volume-off', SPEAKER],
  ['Audio', 'volume-mute', SPEAKER + '<path d="M16 9l6 6M22 9l-6 6"/>'],
  ['Audio', 'volume-plus', SPEAKER + '<path d="M19 8v8M15 12h8"/>'],
  ['Audio', 'volume-minus', SPEAKER + '<path d="M15 12h8"/>'],
  ['Audio', 'mic', MIC],
  ['Audio', 'mic-off', MIC + SLASH],
  ['Audio', 'headphones', '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>'],
  ['Audio', 'headset', '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13" width="4" height="6" rx="1.5"/><rect x="17.5" y="13" width="4" height="6" rx="1.5"/><path d="M19.5 19c0 1.7-1.8 3-4.5 3h-2"/>'],
  ['Audio', 'speaker', `<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/>${dot(12, 6.5, 1.2)}`],
  ['Audio', 'equalizer', '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'],
  ['Audio', 'waveform', '<path d="M2 12h1M6 8v8M10 4v16M14 7v10M18 10v4M22 12h-1"/>'],
  ['Audio', 'levels', '<path d="M5 20v-5M9.5 20V9M14 20v-8M18.5 20V4"/>'],
  ['Audio', 'megaphone', '<path d="M3 10v3a1 1 0 0 0 .8 1L17 17.5v-12L3.8 9a1 1 0 0 0-.8 1z"/><path d="M6 14.6v2.9a2.5 2.5 0 0 0 5 0v-1.6M20.5 9a4 4 0 0 1 0 5"/>'],
  ['Audio', 'push-button', pushButton(true)],
  ['Audio', 'push-button-outline', pushButton(false)],

  // System
  ['System', 'power', '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>'],
  ['System', 'reload', '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>'],
  ['System', 'refresh', '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>'],
  ['System', 'settings', gear(8, 10, 7.4) + '<circle cx="12" cy="12" r="3"/>'],
  ['System', 'cogs', gear(7, 7, 5.2).replace('<path', '<path transform="translate(-3.5 -3.5) scale(.75)"') + '<circle cx="5.5" cy="5.5" r="1.6"/>' + gear(8, 7.5, 5.6).replace('<path', '<path transform="translate(5 5) scale(.8)"') + '<circle cx="14.6" cy="14.6" r="2"/>'],
  ['System', 'sliders', '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'],
  ['System', 'lock', LOCK_BODY + '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>'],
  ['System', 'unlock', LOCK_BODY + '<path d="M8 11V7a4 4 0 0 1 7.7-1.5"/>'],
  ['System', 'shield', SHIELD],
  ['System', 'shield-check', SHIELD + '<path d="M9 12l2 2 4-4"/>'],
  ['System', 'key', '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M17 6l3 3M14.5 8.5l2.5 2.5"/>'],
  ['System', 'monitor', '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'],
  ['System', 'laptop', '<rect x="4" y="4" width="16" height="11" rx="1.5"/><path d="M2 19l2-4h16l2 4z"/>'],
  ['System', 'keyboard', '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h0M10 10h0M14 10h0M18 10h0M6 14h0M18 14h0M10 14h4"/>'],
  ['System', 'mouse', '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>'],
  ['System', 'cpu', '<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'],
  ['System', 'hard-drive', '<rect x="2" y="13" width="20" height="8" rx="2"/><path d="M5.5 13L8 4h8l2.5 9"/><path d="M6 17h0M10 17h0"/>'],
  ['System', 'database', '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'],
  ['System', 'server', '<rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h0M7 17h0"/>'],
  ['System', 'terminal', '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 9l4 3-4 3M13 15h5"/>'],
  ['System', 'code', '<path d="M8 6l-6 6 6 6M16 6l6 6-6 6"/>'],
  ['System', 'bug', '<rect x="7" y="7" width="10" height="13" rx="5"/><path d="M9 7a3 3 0 0 1 6 0M12 11v9M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 20l3-2.5M20 20l-3-2.5"/>'],
  ['System', 'robot', `<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V5M2 13v3M22 13v3M9.5 17h5"/><circle cx="12" cy="3.5" r="1.5"/>${dot(9, 12.5)}${dot(15, 12.5)}`],
  ['System', 'window', '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M6 6.5h0M9 6.5h0"/>'],
  ['System', 'apps', '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'],
  ['System', 'layers', '<path d="M12 2l10 5-10 5L2 7z"/><path d="M2 12l10 5 10-5M2 17l10 5 10-5"/>'],
  ['System', 'fullscreen', '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'],
  ['System', 'exit-fullscreen', '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'],
  ['System', 'screenshot', '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3"/>'],
  ['System', 'wifi', '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h0"/>'],
  ['System', 'bluetooth', '<path d="M7 7l10 10-5 5V2l5 5L7 17"/>'],
  ['System', 'battery', `<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/><rect x="5" y="10" width="8" height="4" ${FILL} stroke="none"/>`],
  ['System', 'plug', '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>'],
  ['System', 'printer', '<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="9" rx="2"/><rect x="6" y="14" width="12" height="8"/>'],
  ['System', 'search', SEARCH],
  ['System', 'zoom-in', SEARCH + '<path d="M11 8v6M8 11h6"/>'],
  ['System', 'zoom-out', SEARCH + '<path d="M8 11h6"/>'],
  ['System', 'eye', EYE],
  ['System', 'eye-off', EYE + SLASH],
  ['System', 'eye-closed', '<path d="M2 10s3.6 6 10 6 10-6 10-6"/><path d="M4.6 13.4l-2 2.1M9 15.6l-.8 2.8M15 15.6l.8 2.8M19.4 13.4l2 2.1"/>'],
  ['System', 'bell', BELL],
  ['System', 'bell-off', BELL + SLASH],
  ['System', 'command', '<path d="M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>'],
  ['System', 'enter', '<path d="M20 4v7a4 4 0 0 1-4 4H4M9 10l-5 5 5 5"/>'],
  ['System', 'puzzle', '<path d="M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4h-4a2 2 0 1 0-4 0H4v-4a2 2 0 1 0 0-4z"/>'],

  // Files
  ['Files', 'folder', '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'],
  ['Files', 'folder-open', '<path d="M3 18V6a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2"/><path d="M3 18l2.5-7h16.5L19.5 18.5A2 2 0 0 1 17.6 20H5a2 2 0 0 1-2-2z"/>'],
  ['Files', 'file', FILE],
  ['Files', 'file-text', FILE + '<path d="M8 13h8M8 17h6"/>'],
  ['Files', 'save', '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>'],
  ['Files', 'download', '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>'],
  ['Files', 'upload', '<path d="M12 15V3M7 8l5-5 5 5M4 21h16"/>'],
  ['Files', 'cloud', `<path d="${CLOUD}"/>`],
  ['Files', 'clipboard', CLIPBOARD],
  ['Files', 'clipboard-list', CLIPBOARD + '<path d="M9 12h6M9 16h4"/>'],
  ['Files', 'clipboard-check', CLIPBOARD + '<path d="M9 14l2 2 4-4"/>'],
  ['Files', 'copy', '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'],
  ['Files', 'scissors', '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'],
  ['Files', 'trash', '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M5 6l1 14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-14M10 11v6M14 11v6"/>'],
  ['Files', 'package', '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'],
  ['Files', 'link', '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'],
  ['Files', 'image', '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>'],
  ['Files', 'camera', '<path d="M3 8a2 2 0 0 1 2-2h2.5l2-3h5l2 3H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>'],
  ['Files', 'book', '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>'],
  ['Files', 'bookmark', '<path d="M6 3h12v18l-6-4-6 4z"/>'],
  ['Files', 'tag', `<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/>${dot(7.5, 7.5)}`],

  // Communication
  ['Communication', 'chat', '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>'],
  ['Communication', 'chat-dots', `<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>${dot(9, 12, 1.2)}${dot(13, 12, 1.2)}${dot(17, 12, 1.2)}`],
  ['Communication', 'message', '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'],
  ['Communication', 'mail', '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 7 10-7"/>'],
  ['Communication', 'send', '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>'],
  ['Communication', 'phone', '<path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 7 7L16 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>'],
  ['Communication', 'user', '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'],
  ['Communication', 'users', '<circle cx="9" cy="8" r="4"/><path d="M1.5 21a7.5 7.5 0 0 1 15 0"/><path d="M16 4.1a4 4 0 0 1 0 7.8M19 14.5a7.5 7.5 0 0 1 3.5 6.5"/>'],
  ['Communication', 'at', '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>'],
  ['Communication', 'share', '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>'],
  ['Communication', 'globe', CIRCLE + '<path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>'],
  ['Communication', 'heart', '<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/>'],
  ['Communication', 'star', '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>'],
  ['Communication', 'smile', CIRCLE + `<path d="M8 14s1.5 2 4 2 4-2 4-2"/>${dot(9, 9.5, 1.2)}${dot(15, 9.5, 1.2)}`],
  ['Communication', 'thumbs-up', '<path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM7 10l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.1 21H7"/>'],
  ['Communication', 'flag', '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>'],
  ['Communication', 'map-pin', '<path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>'],
  ['Communication', 'pin', '<path d="M9 3h6M10 3v6l-4 4h12l-4-4V3M12 13v8"/>'],

  // Gaming
  ['Gaming', 'gamepad', `<path d="M6 7h12a4 4 0 0 1 4 4v3.5a3.5 3.5 0 0 1-6.3 2.1L14.5 15h-5l-1.2 1.6A3.5 3.5 0 0 1 2 14.5V11a4 4 0 0 1 4-4z"/><path d="M7 9.5v4M5 11.5h4"/>${dot(15.5, 10.5, 1.2)}${dot(18, 12.5, 1.2)}`],
  ['Gaming', 'joystick', '<path d="M12 12V7.5"/><circle cx="12" cy="5" r="2.5"/><path d="M4 17l2-4h12l2 4v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>'],
  ['Gaming', 'dice', `<rect x="3" y="3" width="18" height="18" rx="3"/>${dot(8, 8)}${dot(16, 8)}${dot(12, 12)}${dot(8, 16)}${dot(16, 16)}`],
  ['Gaming', 'trophy', '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v3"/><path d="M8.5 21h7l-.8-4H9.3z"/>'],
  ['Gaming', 'crown', '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>'],
  ['Gaming', 'crosshair', `<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>${dot(12, 12, 1.2)}`],
  ['Gaming', 'target', `<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/>${dot(12, 12, 1.8)}`],
  ['Gaming', 'sword', '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>'],
  ['Gaming', 'shield-game', SHIELD + '<path d="M12 6v12M8 10h8"/>'],
  ['Gaming', 'skull', `<path d="M12 2a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8z"/>${dot(9, 11, 1.8)}${dot(15, 11, 1.8)}<path d="M10 20v-2M14 20v-2"/>`],
  ['Gaming', 'ghost', `<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2z"/>${dot(9.5, 10, 1.3)}${dot(14.5, 10, 1.3)}`],
  ['Gaming', 'potion', '<path d="M9 2h6M10 2v6L4.5 18.5A2 2 0 0 0 6.3 21.5h11.4a2 2 0 0 0 1.8-3L14 8V2"/><path d="M7 15h10"/>'],
  ['Gaming', 'rocket', '<path d="M12 15l-3-3a15 15 0 0 1 9-9c.5 3.5-1 7-6 12z"/><path d="M9 12H5l2.5-4H12M12 15v4l4-2.5V12"/><path d="M6.5 16c-1.5 1-2 4-2 4s3-.5 4-2"/>'],
  ['Gaming', 'trophy-star', '<path d="M12 2l2.5 5 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8z"/><path d="M8 22h8"/>'],
  ['Gaming', 'controller-buttons', `${CIRCLE}${dot(12, 7)}${dot(12, 17)}${dot(7, 12)}${dot(17, 12)}`],
  ['Gaming', 'heart-pulse', '<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/><path d="M5 12h3.5l1.5-3 2.5 6 1.5-3H19"/>'],

  // Productivity
  ['Productivity', 'calendar', '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/>'],
  ['Productivity', 'clock', CIRCLE + '<path d="M12 6v6l4 2"/>'],
  ['Productivity', 'timer', '<circle cx="12" cy="14" r="8"/><path d="M12 14l3-3M10 2h4M12 2v4M19 6l1.5-1.5"/>'],
  ['Productivity', 'alarm', '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3L2 6M22 6l-3-3"/>'],
  ['Productivity', 'hourglass', '<path d="M6 2h12M6 22h12M7 2v4l5 6-5 6v4M17 2v4l-5 6 5 6v4"/>'],
  ['Productivity', 'check', '<path d="M4 12.5l5 5L20 6.5"/>'],
  ['Productivity', 'check-circle', CIRCLE + '<path d="M7.5 12.5l3 3 6-6.5"/>'],
  ['Productivity', 'x', '<path d="M6 6l12 12M18 6L6 18"/>'],
  ['Productivity', 'x-circle', CIRCLE + '<path d="M15 9l-6 6M9 9l6 6"/>'],
  ['Productivity', 'plus', '<path d="M12 5v14M5 12h14"/>'],
  ['Productivity', 'minus', '<path d="M5 12h14"/>'],
  ['Productivity', 'info', CIRCLE + `<path d="M12 11v6"/>${dot(12, 7.5, 1.3)}`],
  ['Productivity', 'help', CIRCLE + `<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/>${dot(12, 17, 1.3)}`],
  ['Productivity', 'warning', `<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/>${dot(12, 17, 1.3)}`],
  ['Productivity', 'pencil', '<path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'],
  ['Productivity', 'note', '<path d="M15 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10z"/><path d="M15 21v-6h6"/>'],
  ['Productivity', 'list', '<path d="M9 6h12M9 12h12M9 18h12M4 6h0M4 12h0M4 18h0"/>'],
  ['Productivity', 'checklist', '<path d="M3 6l2 2 3-3M3 13l2 2 3-3M11 7h10M11 14h10M11 20h10M4.5 20h0"/>'],
  ['Productivity', 'calculator', '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h0M12 11h0M16 11h0M8 15h0M12 15h0M16 15h0M8 18.5h0M12 18.5h0M16 18.5h0"/>'],
  ['Productivity', 'chart-bar', '<path d="M3 3v18h18"/><path d="M7.5 17v-5M11.5 17V8M15.5 17v-7M19.5 17V5"/>'],
  ['Productivity', 'chart-line', '<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 6-7"/>'],
  ['Productivity', 'chart-pie', '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 2.5A9 9 0 0 1 21.5 9H15z"/>'],
  ['Productivity', 'briefcase', '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20"/>'],
  ['Productivity', 'lightbulb', '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>'],
  ['Productivity', 'zap', '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'],
  ['Productivity', 'type', '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>'],
  ['Productivity', 'hash', '<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>'],
  ['Productivity', 'cart', '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.5L22 7H6"/>'],
  ['Productivity', 'gift', '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13M12 8C11 5 9 3 7 3.5S6 8 12 8zM12 8c1-3 3-5 5-4.5S18 8 12 8z"/>'],

  // Creative
  ['Creative', 'palette', `<path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>${dot(7.5, 11)}${dot(10, 6.8)}${dot(15, 7)}`],
  ['Creative', 'brush', '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L12 15l-3-3z"/><path d="M8.5 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-3 3 4.5 1.5 9.5.5 9.5-3.5z"/>'],
  ['Creative', 'droplet', '<path d="M12 2.5s-6.5 7-6.5 12a6.5 6.5 0 0 0 13 0c0-5-6.5-12-6.5-12z"/>'],
  ['Creative', 'rgb', '<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5"/><circle cx="12" cy="15" r="5.5"/>'],
  ['Creative', 'rainbow', '<path d="M2 18a10 10 0 0 1 20 0M6 18a6 6 0 0 1 12 0M10 18a2 2 0 0 1 4 0"/>'],
  ['Creative', 'contrast', `<circle cx="12" cy="12" r="9.5"/><path d="M12 2.5a9.5 9.5 0 0 1 0 19z" ${FILL}/>`],
  ['Creative', 'sparkles', '<path d="M10 3l1.8 5.2L17 10l-5.2 1.8L10 17l-1.8-5.2L3 10l5.2-1.8z"/><path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z"/>'],
  ['Creative', 'magic-wand', '<path d="M3 21L14 10"/><path d="M14 10l2-2"/><path d="M17 2v3M17 11v3M12 7h3M19 7h3M14.5 4.5l1 1M19.5 9.5l-1-1M19.5 4.5l-1 1"/>'],
  ['Creative', 'type-cursor', '<path d="M8 3h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8M16 3h-2a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h2M9 12h6"/>'],
  ['Creative', 'infinity', '<path d="M12 12c-2-2.7-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.3 5.5-4zm0 0c2 2.7 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.3-5.5 4z"/>'],

  // Home & weather
  ['Home & weather', 'home', '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'],
  ['Home & weather', 'sun-dim', `<circle cx="12" cy="12" r="4"/>${[[12, 4], [12, 20], [4, 12], [20, 12], [6.3, 6.3], [17.7, 17.7], [6.3, 17.7], [17.7, 6.3]].map(([x, y]) => dot(x, y, 1.1)).join('')}`],
  ['Home & weather', 'sun','<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'],
  ['Home & weather', 'moon', '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'],
  ['Home & weather', 'sleep', '<path d="M4 5h5l-5 6h5M13 11h4l-4 5h4M18.5 3h3l-3 4h3"/>'],
  ['Home & weather', 'cloud-rain', SMALL_CLOUD + '<path d="M8 18v2M12 19v3M16 18v2"/>'],
  ['Home & weather', 'cloud-snow', SMALL_CLOUD + `${dot(8, 19, 1.1)}${dot(12, 21, 1.1)}${dot(16, 19, 1.1)}`],
  ['Home & weather', 'storm', SMALL_CLOUD + '<path d="M13 15l-2.5 3.5h3L11 22"/>'],
  ['Home & weather', 'thermometer', '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>'],
  ['Home & weather', 'umbrella', '<path d="M22 12a10 10 0 0 0-20 0zM12 12v7a2 2 0 0 0 4 0"/>'],
  ['Home & weather', 'fan', '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7s3 4-2 7M14 12c4 0 7 1 7 4s-4 3-7-2M12 14c0 4-1 7-4 7s-3-4 2-7M10 12c-4 0-7-1-7-4s4-3 7 2"/>'],
  ['Home & weather', 'lamp', '<path d="M8 2h8l3 9H5z"/><path d="M12 11v9M8 22h8"/>'],
  ['Home & weather', 'flame', '<path d="M12 22c4 0 7-2.7 7-7 0-4-3-6-4-9-1.5 2-2 3.5-2 5-1.5-1-2.5-3-2.5-5C7 8 5 11 5 15c0 4.3 3 7 7 7z"/>'],
  ['Home & weather', 'leaf', '<path d="M5 21c0-9 5-15 16-16-1 11-7 16-16 16z"/><path d="M5 21l8-8"/>'],
  ['Home & weather', 'tree', '<path d="M12 2l6 8h-3l4 6H5l4-6H6zM12 16v6"/>'],
  ['Home & weather', 'mountain', '<path d="M2 20l7-12 4.5 7 3-4L22 20z"/>'],
  ['Home & weather', 'anchor', '<circle cx="12" cy="5" r="3"/><path d="M12 8v14M5 12H2a10 10 0 0 0 20 0h-3"/>'],

  // Arrows
  ['Arrows', 'arrow-up', '<path d="M12 19V5M5 12l7-7 7 7"/>'],
  ['Arrows', 'arrow-down', '<path d="M12 5v14M5 12l7 7 7-7"/>'],
  ['Arrows', 'arrow-left', '<path d="M19 12H5M12 5l-7 7 7 7"/>'],
  ['Arrows', 'arrow-right', '<path d="M5 12h14M12 5l7 7-7 7"/>'],
  ['Arrows', 'chevron-up', '<path d="M6 15l6-6 6 6"/>'],
  ['Arrows', 'chevron-down', '<path d="M6 9l6 6 6-6"/>'],
  ['Arrows', 'chevron-left', '<path d="M15 6l-6 6 6 6"/>'],
  ['Arrows', 'chevron-right', '<path d="M9 6l6 6-6 6"/>'],
  ['Arrows', 'undo', '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'],
  ['Arrows', 'redo', '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'],
  ['Arrows', 'swap', '<path d="M4 8h16M16 4l4 4-4 4M20 16H4M8 12l-4 4 4 4"/>'],
  ['Arrows', 'move', '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>'],
  ['Arrows', 'external-link', '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/>'],
  ['Arrows', 'log-in', '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>'],
  ['Arrows', 'log-out', '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'],

  // Letters
  ...Object.entries(LETTERS).map(([c, svg]): [Category, string, string] => ['Letters', `letter-${c}`, svg]),

  // Signs
  ['Signs', 'exclamation', `<path d="M12 3v12"/>${dot(12, 20, 1.6)}`],
  ['Signs', 'question', `<path d="M7.5 7.5a4.5 4.5 0 1 1 6.6 4c-1.3.8-2.1 1.7-2.1 3.2v.8"/>${dot(12, 20, 1.6)}`],
  ['Signs', 'section', '<path d="M15.5 5.5C14.7 3.9 13.3 3 11.7 3 9.5 3 8 4.3 8 6c0 4 8 3.5 8 7.5 0 1.4-.9 2.5-2.3 3M8.5 18.5c.8 1.6 2.2 2.5 3.8 2.5 2.2 0 3.7-1.3 3.7-3 0-4-8-3.5-8-7.5 0-1.4.9-2.5 2.3-3"/>'],
  ['Signs', 'dollar', '<path d="M16.5 8c-.7-1.4-2.3-2.5-4.5-2.5-2.6 0-4.5 1.4-4.5 3.4 0 4.6 9 2.6 9 7.2 0 2-1.9 3.4-4.5 3.4-2.2 0-3.9-1.1-4.7-2.6M12 2.5v19"/>'],
  ['Signs', 'euro', '<path d="M18 6.2A7.5 8.5 0 1 0 18 17.8M4 10h10M4 14h10"/>'],
  ['Signs', 'percent', '<path d="M19 4L5 20"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>'],
  ['Signs', 'ampersand', '<path d="M19 21L8.5 10c-1.5-1.6-2-2.6-2-3.8C6.5 4.3 8 3 10 3s3.5 1.3 3.5 3.2c0 2-1.7 3.3-4 4.6l-1.4.8C5.9 12.9 5 14.3 5 16.2 5 19 7.1 21 10.3 21c2.9 0 4.9-1.7 6.7-4.6l1.5-2.4"/>'],
  ['Signs', 'number-sign', '<path d="M5 9h15M4 15h15M10 3.5l-2 17M16 3.5l-2 17"/>'],
  ['Signs', 'plus-sign', '<path d="M12 5v14M5 12h14"/>'],
  ['Signs', 'minus-sign', '<path d="M5 12h14"/>'],
  ['Signs', 'equals', '<path d="M5 9h14M5 15h14"/>'],
  ['Signs', 'asterisk', '<path d="M12 5v14M6 8.5l12 7M18 8.5l-12 7"/>'],
  ['Signs', 'slash', '<path d="M17 3L7 21"/>'],
  ['Signs', 'backslash', '<path d="M7 3l10 18"/>'],
  ['Signs', 'pipe', '<path d="M12 2v20"/>'],
  ['Signs', 'less-than', '<path d="M18 5L6 12l12 7"/>'],
  ['Signs', 'greater-than', '<path d="M6 5l12 7-12 7"/>'],
  ['Signs', 'caret', '<path d="M6 13l6-8 6 8"/>'],
  ['Signs', 'tilde', '<path d="M4 13.5c1.5-2.2 3-3 4.6-3 2.8 0 4 3 6.8 3 1.6 0 3.1-.8 4.6-3"/>'],
  ['Signs', 'at-sign', '<circle cx="12" cy="12" r="3.5"/><path d="M15.5 8.5v5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/>'],
  ['Signs', 'underscore', '<path d="M4 20h16"/>'],
  ['Signs', 'paren-left', '<path d="M15 2c-3 2.8-4.5 6.2-4.5 10s1.5 7.2 4.5 10"/>'],
  ['Signs', 'paren-right', '<path d="M9 2c3 2.8 4.5 6.2 4.5 10s-1.5 7.2-4.5 10"/>'],
  ['Signs', 'bracket-left', '<path d="M15 3h-5v18h5"/>'],
  ['Signs', 'bracket-right', '<path d="M9 3h5v18H9"/>'],
  ['Signs', 'brace-left', '<path d="M15 3h-1a2 2 0 0 0-2 2v4.5A2.5 2.5 0 0 1 9.5 12a2.5 2.5 0 0 1 2.5 2.5V19a2 2 0 0 0 2 2h1"/>'],
  ['Signs', 'brace-right', '<path d="M9 3h1a2 2 0 0 1 2 2v4.5a2.5 2.5 0 0 0 2.5 2.5 2.5 2.5 0 0 0-2.5 2.5V19a2 2 0 0 1-2 2H9"/>'],
  ['Signs', 'colon', `${dot(12, 7.5, 1.8)}${dot(12, 16.5, 1.8)}`],
  ['Signs', 'semicolon', `${dot(12, 7.5, 1.8)}<path d="M12.6 15.5v1.8c0 1.6-.8 2.9-2.1 3.9"/>`],
  ['Signs', 'period', dot(12, 18, 1.8)],
  ['Signs', 'comma', '<path d="M12.6 15v2.3c0 1.7-.8 3-2.1 4"/>'],
  ['Signs', 'quote', '<path d="M12 4v5"/>'],
  ['Signs', 'double-quote', '<path d="M9 4v5M15 4v5"/>'],

  // Fun
  ['Fun', 'coffee', '<path d="M3 8h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M7 2v3M11 2v3M15 2v3"/>'],
  ['Fun', 'beer', '<path d="M5 8h10v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M15 11h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2M5 8a3 3 0 0 1 3-4 3 3 0 0 1 5 0 2.5 2.5 0 0 1 2 4M8.5 12v6M11.5 12v6"/>'],
  ['Fun', 'pizza', `<path d="M12 22L3 6a15 15 0 0 1 18 0z"/><path d="M4.6 8.8a12 12 0 0 1 14.8 0"/>${dot(10, 11.5, 1.2)}${dot(14, 13, 1.2)}${dot(12, 17, 1.2)}`],
  ['Fun', 'paw', '<circle cx="5.5" cy="10" r="2"/><circle cx="9.5" cy="5.5" r="2"/><circle cx="14.5" cy="5.5" r="2"/><circle cx="18.5" cy="10" r="2"/><path d="M12 11c-3 0-6 4-6 7a2.5 2.5 0 0 0 3.5 2.3c1.6-.7 3.4-.7 5 0A2.5 2.5 0 0 0 18 18c0-3-3-7-6-7z"/>'],
  ['Fun', 'cat', `<path d="M4 21V9l2-6 4 4h4l4-4 2 6v12z"/>${dot(9, 12.5, 1.3)}${dot(15, 12.5, 1.3)}<path d="M11 16l1 1 1-1"/>`],
  ['Fun', 'music-party', '<path d="M3 21l6-15 9 9z"/><path d="M14 3.5l1 1M19.5 9l1 1M17 2v3M22 7h-3M20 4l-2 2"/>'],
  ['Fun', 'balloon', '<path d="M12 16c-3.5 0-6-3.2-6-7a6 6 0 0 1 12 0c0 3.8-2.5 7-6 7z"/><path d="M11 16l1 2 1-2M12 18c-1 1.5 1 2.5 0 4"/>'],
  ['Fun', 'diamond', '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M10 3L8 9l4 12 4-12-2-6"/>'],
  ['Fun', 'cube', '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>'],
  ['Fun', 'atom', `<ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>${dot(12, 12, 1.4)}`],
  ['Fun', 'planet', '<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-20 12 12)"/>'],
  ['Fun', 'bolt-circle', CIRCLE + '<path d="M13 6l-4 7h4l-2 5"/>'],
];

export const SVG_ICONS: { category: Category; name: string; svg: string }[] = LIST.map(([category, name, svg]) => ({ category, name, svg }));

const BY_NAME = new Map(SVG_ICONS.map((i) => [i.name, i.svg]));

export function svgMarkup(name: string | undefined) {
  return name ? BY_NAME.get(name) : undefined;
}
