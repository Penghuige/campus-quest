/**
 * The login poster's real torn edge (业主 2026-11-23).
 *
 * `public/auth/login-background.png` is a white paper sheet on the left
 * with a jagged torn edge revealing the blue background on the right.
 * The login-success transition must tear along THAT line — a hand-drawn
 * zigzag cannot match it, and because the poster is painted with
 * `background-size: cover`, the edge's on-screen position also depends on
 * the viewport aspect ratio.
 *
 * So the contour is sampled once from the artwork (rightmost non-blue
 * pixel per row, simplified to 113 vertices, normalized to 0..1) and
 * mapped into viewport pixels at reveal time with the same cover math the
 * CSS uses. `loginReveal.ts` writes the two complementary polygons as
 * inline `clip-path`, so the seam and the artwork's torn edge are the
 * same curve at every viewport size.
 *
 * Regenerate the contour if the artwork changes: scan each row for the
 * last pixel that is not the blue backdrop, simplify the polyline
 * (Douglas–Peucker, ~1.4px), then divide x by width and y by height.
 */

export const LOGIN_ART = { width: 2160, height: 1168 } as const;

/** Torn edge, normalized: [x/2160, y/1168], ordered top → bottom. */
export const TORN_EDGE: ReadonlyArray<readonly [number, number]> = [
  [0.66806, 0], [0.66481, 0.00428], [0.6625, 0.01199], [0.66806, 0.02483],
  [0.66667, 0.03853], [0.66713, 0.04538], [0.66481, 0.05137], [0.66713, 0.05822],
  [0.66759, 0.06764], [0.66435, 0.07534], [0.66435, 0.08562], [0.66019, 0.0976],
  [0.6588, 0.10616], [0.65417, 0.12158], [0.65417, 0.13014], [0.64722, 0.13784],
  [0.64074, 0.15068], [0.62269, 0.16866], [0.61065, 0.16952], [0.60463, 0.17466],
  [0.60556, 0.17723], [0.61713, 0.17808], [0.62685, 0.19692], [0.6287, 0.20548],
  [0.61898, 0.22774], [0.6162, 0.24658], [0.60926, 0.25942], [0.60972, 0.27226],
  [0.60602, 0.28853], [0.60694, 0.29709], [0.60602, 0.30565], [0.60833, 0.3125],
  [0.60741, 0.32106], [0.60787, 0.32877], [0.61852, 0.33818], [0.61991, 0.35103],
  [0.61991, 0.35531], [0.61343, 0.36815], [0.61019, 0.38442], [0.61111, 0.39041],
  [0.61065, 0.4101], [0.61204, 0.41695], [0.61528, 0.42466], [0.61481, 0.44349],
  [0.61898, 0.45976], [0.61528, 0.46832], [0.61389, 0.47688], [0.60556, 0.48545],
  [0.59954, 0.48973], [0.5875, 0.49058], [0.58194, 0.49572], [0.58333, 0.49829],
  [0.59491, 0.49914], [0.6, 0.51113], [0.60787, 0.51969], [0.6125, 0.53339],
  [0.61111, 0.53938], [0.61157, 0.55051], [0.61019, 0.5625], [0.60648, 0.56935],
  [0.60602, 0.58048], [0.60093, 0.59675], [0.60046, 0.60274], [0.60139, 0.60788],
  [0.6, 0.61301], [0.60093, 0.62243], [0.60417, 0.63099], [0.60509, 0.63699],
  [0.61204, 0.6464], [0.61204, 0.65068], [0.59352, 0.67894], [0.59213, 0.68664],
  [0.59352, 0.69606], [0.58935, 0.70462], [0.59028, 0.71318], [0.59352, 0.72517],
  [0.59167, 0.74229], [0.59352, 0.74914], [0.59306, 0.75771], [0.59444, 0.7637],
  [0.59352, 0.77483], [0.59583, 0.78253], [0.5838, 0.79966], [0.58056, 0.80565],
  [0.57963, 0.8125], [0.58194, 0.81849], [0.58935, 0.83048], [0.58981, 0.83476],
  [0.59444, 0.84161], [0.59444, 0.84589], [0.59398, 0.85017], [0.59074, 0.85702],
  [0.59259, 0.87158], [0.58796, 0.87928], [0.58796, 0.88442], [0.5838, 0.89127],
  [0.5838, 0.89983], [0.58241, 0.90668], [0.57593, 0.9161], [0.57269, 0.92637],
  [0.57269, 0.94264], [0.5787, 0.95205], [0.58009, 0.95976], [0.56343, 0.97688],
  [0.55926, 0.97945], [0.54583, 0.98116], [0.55278, 0.98373], [0.5412, 0.98459],
  [0.53796, 0.98716], [0.5375, 0.98887], [0.54815, 0.98973], [0.54722, 0.99486],
  [0.54491, 0.99914],
];

/** The two halves overlap by this much so no hairline seam can show through. */
const SEAM_OVERLAP_PX = 1;

export interface TearPolygons {
  left: string;
  right: string;
}

export interface Viewport {
  width: number;
  height: number;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function polygon(points: ReadonlyArray<readonly [number, number]>): string {
  return `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join(", ")})`;
}

/**
 * Map the artwork's torn edge into viewport pixels and return the two
 * complementary clip-path polygons that meet exactly on that curve.
 *
 * Mirrors the CSS: `background-size: cover`, `background-position: center`,
 * except portrait keeps `left center` (globals.css) so the paper side and
 * the school mark stay in view.
 */
export function tearPolygons({ width, height }: Viewport): TearPolygons {
  if (!(width > 0) || !(height > 0)) {
    return { left: "polygon(0px 0px, 0px 0px, 0px 0px)", right: "polygon(0px 0px, 0px 0px, 0px 0px)" };
  }
  const scale = Math.max(width / LOGIN_ART.width, height / LOGIN_ART.height);
  const drawnWidth = LOGIN_ART.width * scale;
  const drawnHeight = LOGIN_ART.height * scale;
  const portrait = height >= width;
  const offsetX = portrait ? 0 : (width - drawnWidth) / 2;
  const offsetY = (height - drawnHeight) / 2;

  // Reach both screen edges: the sampled contour stops a row short of the
  // artwork's bottom, which would leave a sub-pixel diagonal sliver.
  const contour: Array<readonly [number, number]> = [...TORN_EDGE];
  if (contour[0][1] > 0) {
    contour.unshift([contour[0][0], 0]);
  }
  const tail = contour[contour.length - 1];
  if (tail[1] < 1) {
    contour.push([tail[0], 1]);
  }

  const seam: Array<readonly [number, number]> = contour.map(([u, v]) => [
    round(u * drawnWidth + offsetX),
    round(v * drawnHeight + offsetY),
  ] as const);

  const left: Array<readonly [number, number]> = [
    [0, 0],
    ...seam.map(([x, y]) => [round(x + SEAM_OVERLAP_PX), y] as const),
    [0, round(height)],
  ];
  const right: Array<readonly [number, number]> = [
    ...seam.map(([x, y]) => [round(x - SEAM_OVERLAP_PX), y] as const),
    [round(width), round(height)],
    [round(width), 0],
  ];

  return { left: polygon(left), right: polygon(right) };
}
