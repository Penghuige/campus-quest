import assert from "node:assert/strict";
import test from "node:test";

import { nicknameInitial } from "../components/shell/nicknameInitial";
import { tearPolygons } from "../features/auth/loginTearContour";
import {
  MENTOR_STATE_SHORT,
  MENTOR_STATES,
  MENTOR_TITLES,
  MENTOR_WORK_MODES,
} from "../features/mentors/mentorLabels";

test("nicknameInitial handles empty, Chinese, ASCII, and ZWJ emoji grapheme clusters", () => {
  assert.equal(nicknameInitial(""), "同");
  assert.equal(nicknameInitial("张三"), "张");
  assert.equal(nicknameInitial("Alice"), "A");
  assert.equal(nicknameInitial("👨‍👩‍👧‍👦同学"), "👨‍👩‍👧‍👦");
});

test("tearPolygons returns empty polygons for non-positive viewport and valid complementary polygons otherwise", () => {
  const empty = tearPolygons({ width: 0, height: 900 });
  assert.equal(empty.left, "polygon(0px 0px, 0px 0px, 0px 0px)");
  assert.equal(empty.right, "polygon(0px 0px, 0px 0px, 0px 0px)");

  const landscape = tearPolygons({ width: 1440, height: 900 });
  assert.ok(landscape.left.startsWith("polygon(0px 0px,"));
  assert.ok(landscape.right.endsWith(", 1440px 0px)"));

  const portrait = tearPolygons({ width: 390, height: 844 });
  assert.ok(portrait.left.startsWith("polygon(0px 0px,"));
  assert.ok(portrait.right.endsWith(", 390px 0px)"));
});

test("mentorLabels exposes complete state, work-mode, and title dictionaries", () => {
  assert.equal(MENTOR_STATES.OPEN_FOR_MENTORING, "接受指导申请");
  assert.equal(MENTOR_STATE_SHORT.LIMITED, "名额有限");
  assert.equal(MENTOR_WORK_MODES.EITHER, "线上或线下均可");
  assert.deepEqual(MENTOR_TITLES, ["教授", "副教授", "讲师", "其他"]);
});
