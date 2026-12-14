/**
 * The login veg reveal must tear along the artwork's own torn edge
 * (业主 2026-11-23): the seam is sampled from
 * `public/auth/login-background.png` and mapped through the same
 * `cover` math the CSS uses. These tests pin that contract — if the
 * mapping drifts, the tear silently cuts across the middle of the paper
 * instead of following its jagged edge (the defect this replaced).
 */
import assert from "node:assert/strict";
import test from "node:test";

import { LOGIN_ART, TORN_EDGE, tearPolygons } from "../features/auth/loginTearContour";

type Point = { x: number; y: number };

function parsePolygon(value: string): Point[] {
  assert.match(value, /^polygon\(/);
  const body = value.slice("polygon(".length, -1);
  return body.split(",").map((pair) => {
    const match = /^(-?[\d.]+)px (-?[\d.]+)px$/.exec(pair.trim());
    assert.ok(match, `unexpected polygon point: ${pair}`);
    return { x: Number(match[1]), y: Number(match[2]) };
  });
}

test("the sampled contour is a top-to-bottom normalized polyline", () => {
  assert.ok(TORN_EDGE.length >= 40, "contour must keep the tear's jaggedness");
  assert.equal(TORN_EDGE[0][1], 0, "contour starts at the top edge");
  for (const [u, v] of TORN_EDGE) {
    assert.ok(u > 0.5 && u < 0.75, `seam stays on the artwork's tear (u=${u})`);
    assert.ok(v >= 0 && v <= 1, `v must be normalized (v=${v})`);
  }
  for (let i = 1; i < TORN_EDGE.length; i += 1) {
    assert.ok(TORN_EDGE[i][1] >= TORN_EDGE[i - 1][1], "contour never goes back up");
  }
});

test("landscape: seam follows the artwork's edge through cover cropping", () => {
  const width = 1440;
  const height = 900;
  const { left, right } = tearPolygons({ width, height });
  const leftPoints = parsePolygon(left);
  const rightPoints = parsePolygon(right);

  // cover scales by height here (aspect 1.6 < 2160/1168), so the artwork is
  // cropped horizontally by (1440 - 1664.38) / 2 on each side.
  const scale = height / LOGIN_ART.height;
  const offsetX = (width - LOGIN_ART.width * scale) / 2;
  const expectedTop = TORN_EDGE[0][0] * LOGIN_ART.width * scale + offsetX;
  const last = TORN_EDGE[TORN_EDGE.length - 1];
  const expectedBottom = last[0] * LOGIN_ART.width * scale + offsetX;

  // Left polygon: (0,0) → seam → (0,height).
  assert.deepEqual(leftPoints[0], { x: 0, y: 0 });
  assert.deepEqual(leftPoints[leftPoints.length - 1], { x: 0, y: height });
  const leftSeam = leftPoints.slice(1, -1);
  assert.equal(leftSeam[0].y, 0);
  assert.equal(leftSeam[leftSeam.length - 1].y, height);
  assert.ok(Math.abs(leftSeam[0].x - (expectedTop + 1)) < 0.02, "top seam sits on the torn edge");
  assert.ok(Math.abs(leftSeam[leftSeam.length - 1].x - (expectedBottom + 1)) < 0.02, "bottom seam sits on the torn edge");

  // The seam must be on screen — that is what made the old 52% cut wrong.
  for (const point of leftSeam) {
    assert.ok(point.x > 0 && point.x < width, `seam inside viewport (x=${point.x})`);
  }

  // Right polygon mirrors the same curve, 2px narrower (1px overlap each side).
  assert.deepEqual(rightPoints.slice(-2), [
    { x: width, y: height },
    { x: width, y: 0 },
  ]);
  const rightSeam = rightPoints.slice(0, -2);
  assert.equal(rightSeam.length, leftSeam.length);
  for (let i = 0; i < rightSeam.length; i += 1) {
    assert.equal(rightSeam[i].y, leftSeam[i].y);
    assert.equal(rightSeam[i].x, leftSeam[i].x - 2, "halves meet with a 2px overlap");
  }
});

test("portrait: CSS keeps the paper side left-anchored and the math follows", () => {
  const width = 390;
  const height = 844;
  const { left, right } = tearPolygons({ width, height });
  const leftPoints = parsePolygon(left);
  const rightPoints = parsePolygon(right);

  const scale = height / LOGIN_ART.height;
  const expectedTop = TORN_EDGE[0][0] * LOGIN_ART.width * scale; // offsetX = 0

  assert.ok(Math.abs(leftPoints[1].x - (expectedTop + 1)) < 0.02);
  // The whole viewport is paper: the blue half starts off the right edge.
  const rightSeam = rightPoints.slice(0, -2);
  for (const point of rightSeam) {
    assert.ok(point.x > width, `blue half stays offscreen (x=${point.x})`);
  }
  assert.equal(leftPoints[leftPoints.length - 1].y, height);
});

test("degenerate viewport never emits NaN geometry", () => {
  for (const viewport of [{ width: 0, height: 0 }, { width: 0, height: 800 }]) {
    const { left, right } = tearPolygons(viewport);
    assert.doesNotMatch(left, /NaN|undefined/);
    assert.doesNotMatch(right, /NaN|undefined/);
  }
});
