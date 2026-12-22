import {
  emptyCorrectToday, emptyDayScore, localDate, starterData, upgradeJosekiData, type CorrectToday, type DayScore, type JosekiData,
} from "@joseki/core";

/*
 * Browser storage. Uses the same localStorage keys as the old app, so people
 * who never signed in keep their joseki, high score and today's score.
 */
const KEYS = { josekis: "josekis", high: "highScore", day: "day", dayScore: "dayScore", welcome: "welcomeSeen", starts: "practiceStarts", correct: "correctToday" };

export function loadLocalJoseki(): JosekiData {
  const raw = localStorage.getItem(KEYS.josekis);
  if (!raw) return starterData();
  try {
    return upgradeJosekiData(JSON.parse(raw));
  } catch (e) {
    console.error("Could not read saved joseki; using the starter set", e);
    return starterData();
  }
}

export function saveLocalJoseki(d: JosekiData) {
  localStorage.setItem(KEYS.josekis, JSON.stringify(d));
}

/** Today's score; resets when the local date changes. Old unpadded day strings count as the same day. */
export function loadDayScore(today = localDate()): DayScore {
  const day = localStorage.getItem(KEYS.day);
  const sameDay = day !== null && normalize(day) === today;
  if (!sameDay) return emptyDayScore();
  try {
    return { ...emptyDayScore(), ...JSON.parse(localStorage.getItem(KEYS.dayScore) ?? "{}") };
  } catch {
    return emptyDayScore();
  }
}

export function saveDayScore(s: DayScore, today = localDate()) {
  localStorage.setItem(KEYS.day, today);
  localStorage.setItem(KEYS.dayScore, JSON.stringify(s));
}

export const loadHighScore = () => Number.parseInt(localStorage.getItem(KEYS.high) ?? "0", 10) || 0;
export function saveHighScore(n: number) {
  if (n > loadHighScore()) localStorage.setItem(KEYS.high, String(n));
}

/** The start points chosen on the practice page (position ids), or null if never chosen. Kept on this device. */
export function loadPracticeStarts(): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEYS.starts) ?? "null");
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : null;
  } catch {
    return null;
  }
}
export const savePracticeStarts = (ids: string[]) => localStorage.setItem(KEYS.starts, JSON.stringify(ids));

/** Correct answers per joseki today, so practice can lean away from them. Kept on this device; a new day starts over. */
export function loadCorrectToday(today = localDate()): CorrectToday {
  try {
    const v = JSON.parse(localStorage.getItem(KEYS.correct) ?? "null");
    if (v && typeof v.date === "string" && v.counts && typeof v.counts === "object") return v;
  } catch {
    /* unreadable: start over */
  }
  return emptyCorrectToday(today);
}
export const saveCorrectToday = (c: CorrectToday) => localStorage.setItem(KEYS.correct, JSON.stringify(c));

export const welcomeSeen = () => localStorage.getItem(KEYS.welcome) !== null;
export const markWelcomeSeen = () => localStorage.setItem(KEYS.welcome, "seen");

function normalize(d: string) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(d);
  return m ? `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}` : d;
}
