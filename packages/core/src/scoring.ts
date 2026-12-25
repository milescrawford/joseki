/** Today's score, kept per day on the device. */
export type DayScore = {
  sessionAttempts: number;
  sessionSuccess: number;
  combo: number;
  score: number;
  streak: number;
  /** Comments of joseki completed today. */
  unique: Record<string, true>;
};

export const emptyDayScore = (): DayScore => ({
  sessionAttempts: 0,
  sessionSuccess: 0,
  combo: 0,
  score: 0,
  streak: 0,
  unique: {},
});

const FACTOR = 5;
const BIG_FACTOR = 10;

/** Points for one success: moves x combo bonus x collection bonus x variety bonus. */
export function pointsFor(opts: { playerMoves: number; combo: number; enabledCount: number; uniqueCount: number }): number {
  const m = (v: number, f: number) => Math.max(Math.log10(v) * f, 1);
  return Math.round(
    opts.playerMoves * m(opts.combo, BIG_FACTOR) * m(opts.enabledCount, FACTOR) * m(opts.uniqueCount, FACTOR),
  );
}

export function recordSuccess(s: DayScore, opts: { comment: string; playerMoves: number; enabledCount: number }): DayScore {
  const next: DayScore = { ...s, unique: { ...s.unique, [opts.comment]: true } };
  next.sessionAttempts += 1;
  next.sessionSuccess += 1;
  next.combo += 1;
  if (s.score === 0) next.streak += 1; // first success today extends the streak
  next.score += pointsFor({
    playerMoves: opts.playerMoves,
    combo: next.combo,
    enabledCount: opts.enabledCount,
    uniqueCount: Object.keys(next.unique).length,
  });
  return next;
}

export function recordFailure(s: DayScore): DayScore {
  return { ...s, sessionAttempts: s.sessionAttempts + 1, combo: 0 };
}

export const successRatio = (s: DayScore) =>
  s.sessionAttempts === 0 ? 0 : Math.round((s.sessionSuccess / s.sessionAttempts) * 100);

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Accepts padded or unpadded Y-M-D (the old app wrote "2025-1-5"). */
export function normalizeDate(s: string): string {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) throw new Error(`Bad date: ${s}`);
  return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
}

const dayNumber = (s: string) => {
  const [y, mo, d] = normalizeDate(s).split("-").map(Number);
  return Date.UTC(y!, mo! - 1, d!) / 86_400_000;
};

/**
 * Today's practice as one device left it: the day's score and the correct answers per joseki (end
 * point id). Kept with the score history so another device carries on from it later in the day.
 */
export type TodayState = { date: string; day: DayScore; correct: Record<string, number> };

/**
 * Which of two today states to keep: the later day; on the same day, the one with more attempts
 * (attempts and score only grow during a day), then the higher score. A tie keeps `a`.
 */
export function laterToday(a: TodayState | undefined, b: TodayState | undefined): TodayState | undefined {
  if (!a || !b) return a ?? b;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  if (a.day.sessionAttempts !== b.day.sessionAttempts) return a.day.sessionAttempts > b.day.sessionAttempts ? a : b;
  return b.day.score > a.day.score ? b : a;
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** A today state sent by a client, checked and with its date normalized; undefined if it isn't one. */
export function parseToday(input: unknown): TodayState | undefined {
  const o = input as { date?: unknown; day?: Record<string, unknown>; correct?: unknown } | null;
  if (!o || typeof o.date !== "string" || !o.day || typeof o.day !== "object") return undefined;
  let date: string;
  try {
    date = normalizeDate(o.date);
  } catch {
    return undefined;
  }
  const d = o.day;
  if (![d.sessionAttempts, d.sessionSuccess, d.combo, d.score, d.streak].every(isCount)) return undefined;
  const unique = d.unique;
  if (!unique || typeof unique !== "object" || !Object.values(unique).every((v) => v === true)) return undefined;
  const correct = o.correct;
  if (!correct || typeof correct !== "object" || !Object.values(correct).every(isCount)) return undefined;
  return {
    date,
    day: {
      sessionAttempts: d.sessionAttempts as number, sessionSuccess: d.sessionSuccess as number, combo: d.combo as number,
      score: d.score as number, streak: d.streak as number, unique: { ...(unique as Record<string, true>) },
    },
    correct: { ...(correct as Record<string, number>) },
  };
}

/** Saved score history for a signed-in user, with today's practice from the device that saved last. */
export type ScoreHistory = { highScore: number; days: { date: string; score: number }[]; today?: TodayState };

/** Consecutive days with a score, counting back from `today` (today or yesterday must be present). */
export function streakAsOf(history: ScoreHistory, today: string): number {
  let cur = dayNumber(today);
  let streak = 0;
  for (let i = history.days.length - 1; i >= 0; i--) {
    const d = dayNumber(history.days[i]!.date);
    if (cur - d <= 1) {
      cur = d;
      streak++;
    } else break;
  }
  return streak;
}

/**
 * Merge a day's result into the history, like the old /store-score. A day's score only grows, so the
 * higher of two results for the same day is kept (one device may not have seen another's points yet).
 * `today`, if given, replaces the stored today state when it is later (see `laterToday`).
 */
export function recordDay(history: ScoreHistory, entry: { date: string; score: number; highScore: number; today?: TodayState }): ScoreHistory {
  const date = normalizeDate(entry.date);
  const days = [...history.days];
  if (entry.score > 0) {
    const last = days[days.length - 1];
    if (last && last.date === date) days[days.length - 1] = { date, score: Math.max(last.score, entry.score) };
    else days.push({ date, score: entry.score });
  }
  const today = laterToday(history.today, entry.today);
  return { highScore: Math.max(history.highScore, entry.highScore), days, ...(today ? { today } : {}) };
}

/**
 * Convert the old app's scores.json ({ highScore, streak: [{ date, score }] },
 * dates possibly unpadded) to a ScoreHistory. Days are sorted and de-duplicated
 * (keeping the higher score).
 */
export function upgradeScores(input: unknown): ScoreHistory {
  const o = (input ?? {}) as { highScore?: unknown; streak?: unknown; days?: unknown };
  const list = Array.isArray(o.days) ? o.days : Array.isArray(o.streak) ? o.streak : [];
  const byDate = new Map<string, number>();
  for (const e of list as { date?: unknown; score?: unknown }[]) {
    if (typeof e?.date !== "string") continue;
    let date: string;
    try {
      date = normalizeDate(e.date);
    } catch {
      continue;
    }
    const score = Number(e.score) || 0;
    byDate.set(date, Math.max(score, byDate.get(date) ?? 0));
  }
  const days = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, score]) => ({ date, score }));
  return { highScore: Math.max(0, Number(o.highScore) || 0), days };
}
