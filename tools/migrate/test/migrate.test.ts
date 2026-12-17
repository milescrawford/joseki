import { describe, expect, it } from "vitest";
import { migrate, type Directory, type OldUser, type Source, type Target } from "../src/migrate.js";

const source = (users: OldUser[]): Source => ({ async *users() { yield* users; } });
const directory = (map: Record<string, string[]>): Directory => ({ subsForEmail: async (e) => map[e] ?? [] });
class MemTarget implements Target {
  items = new Map<string, unknown>();
  async has(sub: string, kind: string) { return this.items.has(`${sub}/${kind}`); }
  async put(sub: string, kind: string, v: unknown) { this.items.set(`${sub}/${kind}`, v); }
}

const oldJoseki = [{ id: 1, comment: "c", moves: ["3,3", "pass", "2,5"] }];
const oldScores = { highScore: 50, streak: [{ date: "2025-1-2", score: 10 }] };

describe("migrate", () => {
  it("dry run changes nothing", async () => {
    const t = new MemTarget();
    const r = await migrate({ source: source([{ email: "a@x", joseki: oldJoseki, scores: oldScores }]), directory: directory({ "a@x": ["s1"] }), target: t, write: false });
    expect(r.outcomes).toEqual([{ email: "a@x", status: "would_migrate", sub: "s1", joseki: 1, days: 1 }]);
    expect(t.items.size).toBe(0);
  });

  it("writes upgraded data keyed by Cognito id", async () => {
    const t = new MemTarget();
    await migrate({ source: source([{ email: "a@x", joseki: oldJoseki, scores: oldScores }]), directory: directory({ "a@x": ["s1"] }), target: t, write: true });
    expect(t.items.get("s1/JOSEKI")).toMatchObject({ version: 3 });
    expect(t.items.get("s1/SCORES")).toEqual({ highScore: 50, days: [{ date: "2025-01-02", score: 10 }] });
  });

  it("skips users it can't match or validate, and never overwrites by default", async () => {
    const t = new MemTarget();
    await t.put("s3", "JOSEKI", { mine: true });
    const r = await migrate({
      source: source([
        { email: "nobody@x", joseki: oldJoseki },
        { email: "twice@x", joseki: oldJoseki },
        { email: "bad@x", joseki: { version: 2, groups: "?" } },
        { email: "new@x", joseki: oldJoseki },
      ]),
      directory: directory({ "twice@x": ["a", "b"], "bad@x": ["s2"], "new@x": ["s3"] }),
      target: t,
      write: true,
    });
    expect(r.outcomes.map((o) => o.status)).toEqual(["skipped", "skipped", "skipped", "skipped"]);
    expect(t.items.get("s3/JOSEKI")).toEqual({ mine: true });
    expect(t.items.has("s2/JOSEKI")).toBe(false);
    expect(r.counts["skipped: no Cognito user with this email"]).toBe(1);
  });

  it("can overwrite when asked", async () => {
    const t = new MemTarget();
    await t.put("s3", "JOSEKI", { mine: true });
    await migrate({ source: source([{ email: "new@x", joseki: oldJoseki }]), directory: directory({ "new@x": ["s3"] }), target: t, write: true, overwrite: true });
    expect(t.items.get("s3/JOSEKI")).toMatchObject({ version: 3 });
  });
});
