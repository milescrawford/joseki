import { describe, expect, it } from "vitest";
import { emptyDayScore, normalizeDate, pointsFor, recordDay, recordFailure, recordSuccess, streakAsOf, successRatio } from "../src/index.js";

describe("scoring", () => {
  it("matches the original formula", () => {
    // 4 moves, combo 1, 24 joseki, 1 unique: 4 * 1 * max(log10(24)*5,1) * 1
    expect(pointsFor({ playerMoves: 4, combo: 1, enabledCount: 24, uniqueCount: 1 })).toBe(Math.round(4 * Math.log10(24) * 5));
  });

  it("tracks combo, streak and ratio", () => {
    let s = emptyDayScore();
    s = recordSuccess(s, { comment: "a", playerMoves: 3, enabledCount: 10 });
    expect(s.streak).toBe(1);
    s = recordSuccess(s, { comment: "b", playerMoves: 3, enabledCount: 10 });
    expect(s.streak).toBe(1);
    expect(s.combo).toBe(2);
    s = recordFailure(s);
    expect(s.combo).toBe(0);
    expect(successRatio(s)).toBe(67);
    expect(Object.keys(s.unique)).toEqual(["a", "b"]);
  });

  it("normalizes old unpadded dates", () => {
    expect(normalizeDate("2025-1-5")).toBe("2025-01-05");
  });

  it("counts streaks like the old API", () => {
    const h = { highScore: 0, days: [
      { date: "2026-12-10", score: 5 },
      { date: "2026-12-12", score: 5 },
      { date: "2026-12-13", score: 5 },
      { date: "2026-12-14", score: 5 },
    ] };
    expect(streakAsOf(h, "2026-12-15")).toBe(3);
    expect(streakAsOf(h, "2026-12-14")).toBe(3);
    expect(streakAsOf(h, "2026-12-17")).toBe(0);
  });

  it("records days and high scores", () => {
    let h = { highScore: 10, days: [] as { date: string; score: number }[] };
    h = recordDay(h, { date: "2026-1-5", score: 3, highScore: 3 });
    h = recordDay(h, { date: "2026-01-05", score: 8, highScore: 12 });
    h = recordDay(h, { date: "2026-01-06", score: 0, highScore: 12 });
    expect(h).toEqual({ highScore: 12, days: [{ date: "2026-01-05", score: 8 }] });
  });
});

import { upgradeScores } from "../src/index.js";

describe("upgradeScores", () => {
  it("converts the old scores.json", () => {
    const old = { highScore: 120, streak: [{ date: "2025-1-9", score: 5 }, { date: "2025-1-10", score: 7 }, { date: "2025-01-10", score: 3 }] };
    expect(upgradeScores(old)).toEqual({ highScore: 120, days: [{ date: "2025-01-09", score: 5 }, { date: "2025-01-10", score: 7 }] });
  });
  it("tolerates junk", () => {
    expect(upgradeScores({ streak: [{ date: "nope" }, null] })).toEqual({ highScore: 0, days: [] });
    expect(upgradeScores(null)).toEqual({ highScore: 0, days: [] });
  });
});
