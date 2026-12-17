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

export async function loadJoseki(config: AppConfig): Promise<JosekiData> {
  const local = loadLocalJoseki();
  if (!signedIn()) return local;
  const api = new Api(config);
  const remote = await api.loadJoseki();
  if (remote === undefined) return local; // token expired and could not refresh
  if (remote === null) {
    await api.saveJoseki(local);
    return local;
  }
  saveLocalJoseki(remote);
  return remote;
}

export async function saveJoseki(config: AppConfig, d: JosekiData): Promise<void> {
  saveLocalJoseki(d);
  if (signedIn()) await new Api(config).saveJoseki(d);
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
