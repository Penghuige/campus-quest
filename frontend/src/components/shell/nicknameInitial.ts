/**
 * Audit #4: one grapheme-safe initial helper (nicknames are validated
 * per grapheme cluster; Array.from splits ZWJ emoji in half). Shared by
 * the student and innovation shells so the avatar chip stays consistent.
 */
export function nicknameInitial(nickname: string): string {
  const segmenter = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
  const first = segmenter.segment(nickname)[Symbol.iterator]().next();
  return first.done ? "同" : first.value.segment;
}
