import { localDate, type JosekiData, type TodayState } from "@joseki/core";
import { Api } from "./api";
import { currentSession } from "./auth";
import type { AppConfig } from "./config";
import { loadHighScore, loadLocalJoseki, saveHighScore, saveLocalJoseki } from "./storage";

/*
 * Where joseki and scores live. Signed out: the browser only. Signed in: the
 * server is the source of truth, with a local copy. On first sign-in, joseki
 * saved in this browser are uploaded if the server has none yet. Pages check
 * the server again when the person comes back to them (see useOnReturn), to
 * pick up what was saved on another device meanwhile.
 */

export const signedIn = () => currentSession() !== null;
export { ConflictError } from "./api";

/** The revision of the server's copy this page last loaded or saved. */
let serverRev = 0;

export async function loadJoseki(config: AppConfig): Promise<JosekiData> {
  const local = loadLocalJoseki();
  if (!signedIn()) return local;
  const api = new Api(config);
  const remote = await api.loadJoseki();
  if (remote === undefined) return local; // token expired and could not refresh
  if (remote === null) {
    serverRev = (await api.saveJoseki(local, 0)) ?? 0;
    return local;
  }
  serverRev = remote.rev;
  saveLocalJoseki(remote.data);
  return remote.data;
}

let latest: JosekiData | null = null;
let running: Promise<void> | null = null;
/** Counts saves from this page, so a refresh that overlaps one is dropped. */
let edits = 0;

/**
 * The joseki saved from another device since this page loaded or saved them, or null if they haven't
 * changed (or not signed in, or a save from this page is under way: this page's copy is newer).
 */
export async function refreshJoseki(config: AppConfig): Promise<JosekiData | null> {
  if (!signedIn() || running) return null;
  const before = edits;
  const remote = await new Api(config).loadJoseki();
  if (!remote || remote.rev === serverRev || edits !== before || running) return null;
  serverRev = remote.rev;
  saveLocalJoseki(remote.data);
  return remote.data;
}

// The server's copy wins on load, so leaving mid-save would lose the edit: ask the browser to warn.
window.addEventListener("beforeunload", (e) => {
  if (running) e.preventDefault();
});

/**
 * Save locally at once and, when signed in, to the server. Server saves run one at a time; edits made
 * while one is running are sent together afterwards (only the newest version). Rejects with
 * ConflictError if the joseki were saved from another device since this page loaded them.
 */
export function saveJoseki(config: AppConfig, d: JosekiData): Promise<void> {
  saveLocalJoseki(d);
  edits++;
  if (!signedIn()) return Promise.resolve();
  latest = d;
  running ??= (async () => {
    try {
      const api = new Api(config);
      while (latest) {
        const next = latest;
        latest = null;
        serverRev = (await api.saveJoseki(next, serverRev)) ?? serverRev;
      }
    } finally {
      latest = null;
      running = null;
    }
  })();
  return running;
}

/** High score, streak and today's practice (as another device may have left it) from the server, if signed in. */
export async function loadServerScores(config: AppConfig): Promise<{ highScore: number; streak: number; today?: TodayState } | null> {
  if (!signedIn()) return null;
  const r = await new Api(config).loadScores(localDate());
  if (!r) return null;
  saveHighScore(r.highScore);
  return r;
}

/** Save today's score, with today's practice so another device can carry on from it. */
export async function saveServerScore(config: AppConfig, today: TodayState): Promise<void> {
  if (!signedIn()) return;
  await new Api(config).saveScore({ date: today.date, score: today.day.score, highScore: loadHighScore(), today });
}
