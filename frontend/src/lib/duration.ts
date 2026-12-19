/**
 * Human-friendly duration formatting for task windows and deadlines.
 * Server values stay authoritative (minutes); this module is display-only.
 */
export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return "—";
  }
  const whole = Math.round(minutes);
  if (whole < 60) {
    return `${whole} 分钟`;
  }
  const totalHours = Math.floor(whole / 60);
  const restMinutes = whole % 60;
  if (totalHours < 24) {
    return restMinutes === 0 ? `${totalHours} 小时` : `${totalHours} 小时 ${restMinutes} 分钟`;
  }
  const days = Math.floor(totalHours / 24);
  const restHours = totalHours % 24;
  if (restHours === 0 && restMinutes === 0) {
    return `${days} 天`;
  }
  if (restMinutes === 0) {
    return `${days} 天 ${restHours} 小时`;
  }
  return `${days} 天 ${restHours} 小时 ${restMinutes} 分钟`;
}

/** Compact variant for chips/facts: "7 天" / "2 小时" / "45 分钟". */
export function formatDurationShort(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return "—";
  }
  const whole = Math.round(minutes);
  if (whole < 60) {
    return `${whole} 分钟`;
  }
  if (whole < 1440) {
    const hours = whole / 60;
    return Number.isInteger(hours) ? `${hours} 小时` : `${hours.toFixed(1)} 小时`;
  }
  const days = whole / 1440;
  return Number.isInteger(days) ? `${days} 天` : `${days.toFixed(1)} 天`;
}

/** Convert a "领取后 N 分钟" style display into "领取后 7 天内". */
export function formatRelativeWindowMinutes(minutes: number | null | undefined): string {
  const text = formatDurationShort(minutes);
  return text === "—" ? "—" : `${text}内`;
}