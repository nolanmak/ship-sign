// Code emails per person per proposal: one a minute, five an hour.
const GAP = 60_000, WINDOW = 3600_000, MAX = 5;

export function nextWindow(prev, now) {
  if (!prev) return { sentAt: now, windowStart: now, sent: 1 };
  if (now - prev.sentAt < GAP) return null;
  if (now - prev.windowStart >= WINDOW) return { sentAt: now, windowStart: now, sent: 1 };
  return prev.sent >= MAX ? null : { sentAt: now, windowStart: prev.windowStart, sent: prev.sent + 1 };
}
