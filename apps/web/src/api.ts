import type { JosekiData, TodayState } from "@joseki/core";
import { idToken } from "./auth";
import type { AppConfig } from "./config";

/** Thin client for the API (served at /api on the same site). */
export class Api {
  constructor(private readonly config: AppConfig, private readonly base = "/api") {}

  private async call(method: string, path: string, body?: unknown): Promise<Response | null> {
    const token = await idToken(this.config);
    if (!token) return null;
    return fetch(`${this.base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  private static async json<T>(r: Response): Promise<T> {
    if (!r.headers.get("content-type")?.includes("application/json")) throw new Error(`Unexpected response from the server (${r.status})`);
    return (await r.json()) as T;
  }

  /** The user's saved joseki and their revision, null if none saved yet, undefined if signed out. */
  async loadJoseki(): Promise<{ data: JosekiData; rev: number } | null | undefined> {
    const r = await this.call("GET", "/joseki");
    if (!r) return undefined;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Could not load joseki (${r.status})`);
    return Api.json<{ data: JosekiData; rev: number }>(r);
  }

  /**
   * Save over revision `baseRev` (0: nothing saved yet). Returns the new revision, or undefined if
   * signed out. Throws ConflictError if the joseki were saved from somewhere else since.
   */
  async saveJoseki(d: JosekiData, baseRev: number): Promise<number | undefined> {
    const r = await this.call("PUT", "/joseki", { data: d, baseRev });
    if (!r) return undefined;
    if (r.status === 409) throw new ConflictError("Your joseki were changed on another device.");
    if (!r.ok) throw new Error(`Could not save joseki (${r.status})`);
    return (await Api.json<{ rev: number }>(r)).rev;
  }

  async loadScores(date: string): Promise<{ highScore: number; streak: number; today?: TodayState } | null | undefined> {
    const r = await this.call("GET", `/scores?date=${encodeURIComponent(date)}`);
    if (!r) return undefined;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Could not load scores (${r.status})`);
    return Api.json<{ highScore: number; streak: number; today?: TodayState }>(r);
  }

  async saveScore(s: { date: string; score: number; highScore: number; today: TodayState }): Promise<void> {
    const r = await this.call("POST", "/scores", s);
    if (r && !r.ok) throw new Error(`Could not save score (${r.status})`);
  }
}

/** The joseki were saved from another device since this page loaded them. */
export class ConflictError extends Error {}
