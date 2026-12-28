'use strict';
/** Generates the animated SVG keychain artwork used as dummy product photos. */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BACKDROPS = ['#F3F0FF', '#FFF0F6', '#EEF9F3'];
const TILTS = [-10, 0, 9];

function keychainSvg(p, shot) {
  const color = p.colors[(shot - 1) % p.colors.length];
  const accent = color.hex;
  const tilt = TILTS[shot - 1];
  const bg = BACKDROPS[shot - 1];

  const shapes = {
    'Metal & Titanium': `
      <rect x="-70" y="-120" width="140" height="240" rx="70" fill="none" stroke="${accent}" stroke-width="24"/>
      <rect x="-30" y="-120" width="60" height="18" rx="9" fill="#C9CDD6"/>
      <path d="M-40 20 H40" stroke="#fff" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/>`,
    'Leather': `
      <rect x="-120" y="-50" width="240" height="100" rx="16" fill="${accent}"/>
      <rect x="-102" y="-32" width="204" height="64" rx="8" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-dasharray="9 7"/>
      <circle cx="-96" cy="0" r="9" fill="#fff"/>`,
    'Enamel & Art': `
      <circle r="112" fill="${accent}"/>
      <circle r="94" fill="none" stroke="#E7C46B" stroke-width="6"/>
      <path d="M-56 8 Q-14 -58 42 -10 Q-14 48 -56 8Z" fill="#fff" opacity=".92"/>
      <path d="M42 -10 L70 -36 L66 10 Z" fill="#fff" opacity=".92"/>
      <circle cx="-24" cy="-2" r="6" fill="${accent}"/>`,
    'Smart & Utility': `
      <rect x="-80" y="-130" width="160" height="260" rx="30" fill="${accent}"/>
      <path d="M-44 -30 A50 50 0 0 1 44 -30 M-62 -48 A78 78 0 0 1 62 -48 M-22 -12 A22 22 0 0 1 22 -12"
            fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
      <circle cx="0" cy="62" r="18" fill="#fff" opacity=".35"/>`,
  };

  const body = shapes[p.category] || shapes['Metal & Titanium'];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" role="img" aria-label="${esc(p.name)}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="40%" r="60%">
      <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="${bg}"/>
    </radialGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="600" height="600" fill="${bg}"/>
  <circle cx="300" cy="300" r="230" fill="url(#glow)"/>
  <ellipse cx="300" cy="545" rx="150" ry="16" fill="#0B0B0F" opacity=".08"/>
  <g transform="translate(300 300)">
    <g>
      <animateTransform attributeName="transform" type="rotate" values="${tilt - 5} 0 0;${tilt + 5} 0 0;${tilt - 5} 0 0"
        dur="${4 + shot}s" repeatCount="indefinite" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1"/>
      <path d="M0 -300 V-150" stroke="#B4B9C4" stroke-width="5" stroke-dasharray="12 7" fill="none"/>
      <circle cx="0" cy="-168" r="24" fill="none" stroke="#B4B9C4" stroke-width="8"/>
      ${body}
      <rect x="-120" y="-120" width="240" height="240" fill="url(#sheen)" opacity="0"/>
    </g>
  </g>
  <text x="32" y="572" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="600" fill="#6B7280" letter-spacing="2">CARRY CO. · ${shot}/3</text>
  <text x="568" y="572" text-anchor="end" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="700" fill="${accent}">${esc(p.category.toUpperCase())}</text>
</svg>`;
}

module.exports = { keychainSvg };
