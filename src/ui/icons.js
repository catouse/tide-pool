const shapes = {
  link: '<path d="m9 15 6-6m-5 0 3.6-3.6a4.24 4.24 0 1 1 6 6L16 15M8 9l-3.6 3.6a4.24 4.24 0 0 0 6 6L14 15"/>',
  binoculars: '<path d="M2.5 14.4 5.7 5c.5-1.6 4.3-1.4 4.3.9V16m4 0V5.9c0-2.3 3.8-2.5 4.3-.9l3.2 9.4M10 9h4m-4 4h4"/><circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/>',
  leaf: '<path d="M5.5 17.5C1 8 9 5 20.5 3.5 20 16 15 22 6 17.5ZM3 21l12-12M9 15l-.3-4M12 12l4 .2"/>',
  sun: '<circle cx="12" cy="12" r="4.3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.5 1.5m11.14 11.14 1.5 1.5m-14.14 0 1.5-1.5M17.57 6.43l1.5-1.5"/>',
  moon: '<path d="M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z"/><path d="M18 2v6m-3-3h6"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3zM16.5 9.5l5 5m0-5-5 5"/>',
  replay: '<path d="M3.5 4.5v6h6M3.8 10a8.5 8.5 0 1 1 1.4 7"/>',
  pause: '<path stroke-width="2.65" d="M8.5 5.2v13.6m7-13.6v13.6"/>',
  play: '<path d="M7 4.2 19.4 12 7 19.8Z" fill="currentColor" stroke-width="1.3"/>',
  full: '<path d="M8 3.7H3.7V8m12.3-4.3h4.3V8M3.7 16v4.3H8m8 0h4.3V16"/>',
  small: '<path d="M8 3.7V8H3.7M16 3.7V8h4.3M3.7 16H8v4.3m8 0V16h4.3"/>',
  wave: '<path d="M2 7c5 4 5-4 10 0s5-4 10 0M2 12c5 4 5-4 10 0s5-4 10 0M2 17c5 4 5-4 10 0s5-4 10 0"/>',
  home: '<path d="M8 3.5H5a1.5 1.5 0 0 0-1.5 1.5v3m13-4.5H19A1.5 1.5 0 0 1 20.5 5v3m0 8v3a1.5 1.5 0 0 1-1.5 1.5h-3m-8 0H5A1.5 1.5 0 0 1 3.5 19v-3"/><path d="M6.5 14.5c2.6 1.8 3.8-1.7 5.5-.4 1.8 1.5 3.4 1 5.5-.3M8.6 11a3.4 3.4 0 0 1 6.8 0"/>',
  crab: '<path d="M6.2 13.3c0-2.4 2.8-3.8 5.8-3.8s5.8 1.4 5.8 3.8c0 2.6-2.8 4.1-5.8 4.1s-5.8-1.5-5.8-4.1ZM8 10 6 8.5m10 1.5 2-1.5M6.2 12.7 3 11.8l-1.6 2.1m16.4-1.2 3.2-.9 1.6 2.1M6.8 15l-3 .4-1.2 2.8m14.6-3.2 3 .4 1.2 2.8M9 17l-2.5 1.2-.6 2.7M15 17l2.5 1.2.6 2.7M10 9.5l-.4-2.1m4.4 2.1.4-2.1"/><path d="M6 8.5C3.1 9 1.3 5.4 3.3 3.2L5 5.7 7.6 4A3.3 3.3 0 0 1 6 8.5Zm12 0c2.9.5 4.7-3.1 2.7-5.3L19 5.7 16.4 4a3.3 3.3 0 0 0 1.6 4.5Z"/>',
  shell:
    '<path d="M17.3 10.5C16 4.2 8.9 2.3 5 6.7c-4.4 5.1-2 12 3.1 13.5 3.5 1 10-.2 12.1-1.1l-3.7-4.2c-1.7-1.8-2.7-2-3.9.1-1.8 3.2-7 1.3-6.9-2.5.1-3.4 4.4-4.7 6-2.1 1.3 2-.8 4-2.2 2.9-.5-.4-.6-1.3-.1-1.6M17.8 5.2h5.4M20.5 2.5v5.4"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  up: '<path d="m6 14.5 6-6 6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 1 1 4.7 2.5c-1 .7-1.8 1.1-1.8 2.3m0 2.8v.1"/>',
}

export const icon = (name) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
  shapes[name] +
  '</svg>'

// The aperture, spire and markings should still be distinguishable at 30 px.
const shells = {
  light: `
    <path fill="currentColor" d="M4 22C1 12 11 6 18 7Q29 2 32 12C35 21 26 27 15 27Q6 29 4 22"/>
    <path stroke="#32645c" stroke-width="2.5" d="M10 11Q19 9 23 25M15 8Q26 9 28 21M20 7Q32 7 31 16"/>
    <path stroke="#d5e9c8" stroke-width="1.6" d="M31 13C29 6 20 8 23 12Q25 15 27 12"/>
    <ellipse cx="11.6" cy="20.1" rx="8.3" ry="5.9" transform="rotate(33 11.6 20.1)" stroke="#e6efd9" stroke-width="1.8" fill="#1b393b"/>`,
  roomy: `
    <path fill="currentColor" d="M4 22C1 14 7 6 15 6Q19 2 23 4L29 2Q32 3 31 8Q35 11 32 16C34 25 21 32 10 29Q5 28 4 22"/>
    <path stroke="#b16c46" stroke-width="2.2" d="M22 5Q30 6 31 15M15 7Q26 6 29 22M10 9Q20 8 24 27"/>
    <path stroke="#fff7dc" stroke-width="2" fill="#78432e" d="M6 12C13 8 23 19 20 26S-1 26 6 12Z"/>
    <path fill="#362529" d="M6 14C10 11 18 19 17 23S2 25 6 14"/>`,
  heavy: `
    <path fill="currentColor" d="M4 23Q2 16 10 13Q10 9 16 9Q16 5 22 6L32 1L30 10Q32 15 27 17Q28 22 22 24Q19 32 7 29Z"/>
    <path stroke="#823822" stroke-width="3" d="M22 7Q28 7 29 13M15 11Q23 9 26 19M10 15Q18 13 21 25"/>
    <path stroke="#ffda9d" stroke-width="1.7" d="M20 6Q28 6 30 11M13 10Q23 7 27 17M7 15Q18 10 23 24"/>
    <path stroke="#ffe2b8" stroke-width="2.3" fill="#412324" d="M4 28C3 14 10 14 16 24Q18 29 4 28Z"/>`,
  chipped: `
    <path fill="currentColor" d="M3 21Q1 10 13 7Q15 4 21 5L29 3Q32 5 31 9Q37 19 27 25Q22 30 10 28L12 23Z"/>
    <path stroke="#893a24" stroke-width="3.2" d="M22 6Q32 8 31 19M15 8Q26 8 27 24M10 10Q19 10 21 27"/>
    <path fill="#3f2622" stroke="#ffe0ae" stroke-width="2.1" d="M4 22C1 14 7 10 12 14Q21 21 17 27L12 28L13 22L8 24L7 20Z"/>
    <path stroke="#76301d" stroke-width="1.4" d="M15 16L18 14L16 11L19 8"/>`,
}

export const shellIcon = (style, scale) =>
  `<svg viewBox="0 0 36 32" aria-hidden="true" fill="none" stroke-linejoin="round" style="--size:${scale}">${shells[style]}</svg>`
