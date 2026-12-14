/**
 * Student-shell decorative backdrop (owner 2026-11-24 hero refresh):
 * two blue/yellow bubble clusters in the page corners plus three
 * stacked, irregular yellow→blue waves pinned to the page bottom.
 *
 * Pure decoration — `aria-hidden`, `pointer-events: none`, and z-indexed
 * BEHIND the shell content (the `.app-body--wash` rule lifts the
 * topbar / tabbar / main above it). No animation: the wave tops are
 * hand-drawn cubic beziers whose peak heights, wavelengths and
 * undulations all differ, so nothing reads as a uniform repeating tile.
 *
 * Rendered once per shell frame (authenticated + optimistic) and by the
 * dev hero preview, so the chrome review matches the logged-in page.
 */
export function ShellBackdrop() {
  return (
    <div className="shell-backdrop" aria-hidden="true">
      <span className="shell-bubble shell-bubble--blue-tl" />
      <span className="shell-bubble shell-bubble--yellow-tr" />
      <span className="shell-bubble shell-bubble--yellow-mid" />
      <span className="shell-bubble shell-bubble--blue-br" />

      <svg
        className="shell-waves"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        focusable="false"
      >
        <defs>
          <linearGradient id="shell-wave-1" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fdf7e8" />
            <stop offset="1" stopColor="#eef4ff" />
          </linearGradient>
          <linearGradient id="shell-wave-2" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fbf0d2" />
            <stop offset="1" stopColor="#dbe5fc" />
          </linearGradient>
          <linearGradient id="shell-wave-3" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#f5e3a6" />
            <stop offset="1" stopColor="#c4d4f5" />
          </linearGradient>
        </defs>

        {/* Back layer — lightest, tallest peaks, widest wavelength. */}
        <path
          className="shell-waves__layer shell-waves__layer--1"
          fill="url(#shell-wave-1)"
          d="M0,320 L0,150 C120,80 220,60 340,110 C470,160 560,70 700,100 C840,130 940,50 1080,90 C1220,130 1330,70 1440,120 L1440,320 Z"
        />
        {/* Middle layer — mid tone, shorter peaks, uneven spacing. */}
        <path
          className="shell-waves__layer shell-waves__layer--2"
          fill="url(#shell-wave-2)"
          d="M0,320 L0,210 C100,160 200,150 320,190 C430,225 540,140 680,180 C800,215 900,150 1040,185 C1170,218 1280,160 1440,200 L1440,320 Z"
        />
        {/* Front layer — deepest, lowest/nearest, tightest wobble. */}
        <path
          className="shell-waves__layer shell-waves__layer--3"
          fill="url(#shell-wave-3)"
          d="M0,320 L0,265 C140,225 250,245 380,262 C500,277 620,220 760,250 C890,278 1000,230 1130,258 C1260,283 1360,245 1440,268 L1440,320 Z"
        />
      </svg>
    </div>
  );
}
