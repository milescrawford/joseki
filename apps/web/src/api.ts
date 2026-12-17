import type { JosekiData } from "@joseki/core";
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

  /** The user's saved joseki, null if none saved yet, undefined if signed out. */
  async loadJoseki(): Promise<JosekiData | null | undefined> {
    const r = await this.call("GET", "/joseki");
    if (!r) return undefined;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Could not load joseki (${r.status})`);
    return Api.json<JosekiData>(r);
  }

  async saveJoseki(d: JosekiData): Promise<void> {
    const r = await this.call("PUT", "/joseki", d);
    if (r && !r.ok) throw new Error(`Could not save joseki (${r.status})`);
  }

  async loadScores(date: string): Promise<{ highScore: number; streak: number } | null | undefined> {
    const r = await this.call("GET", `/scores?date=${encodeURIComponent(date)}`);
    if (!r) return undefined;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Could not load scores (${r.status})`);
    return Api.json<{ highScore: number; streak: number }>(r);
  }

  async saveScore(s: { date: string; score: number; highScore: number }): Promise<void> {
    const r = await this.call("POST", "/scores", s);
    if (r && !r.ok) throw new Error(`Could not save score (${r.status})`);
  }
}
