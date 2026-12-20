import { localDate, type JosekiData } from "@joseki/core";
import { Api } from "./api";
import { currentSession } from "./auth";
import type { AppConfig } from "./config";
import { loadHighScore, loadLocalJoseki, saveHighScore, saveLocalJoseki } from "./storage";

/*
 * Where joseki and scores live. Signed out: the browser only. Signed in: the
 * server is the source of truth, with a local copy. On first sign-in, joseki
 * saved in this browser are uploaded if the server has none yet.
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

/** High score and streak from the server, if signed in. */
export async function loadServerScores(config: AppConfig): Promise<{ highScore: number; streak: number } | null> {
  if (!signedIn()) return null;
  const r = await new Api(config).loadScores(localDate());
  if (!r) return null;
  saveHighScore(r.highScore);
  return r;
}

export async function saveServerScore(config: AppConfig, score: number): Promise<void> {
  if (!signedIn()) return;
  await new Api(config).saveScore({ date: localDate(), score, highScore: loadHighScore() });
}
