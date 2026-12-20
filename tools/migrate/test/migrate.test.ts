import { describe, expect, it } from "vitest";
import { migrate, type Directory, type Kind, type OldUser, type Source, type Target, type TargetItem } from "../src/migrate.js";

const source = (users: OldUser[]): Source => ({ async *users() { yield* users; } });
const directory = (map: Record<string, string[]>): Directory => ({ subsForEmail: async (e) => map[e] ?? [] });
class MemTarget implements Target {
  items = new Map<string, TargetItem & { value: unknown }>();
  now = "2026-12-20T00:00:00.000Z";
  async get(sub: string, kind: Kind) { return this.items.get(`${sub}/${kind}`); }
  async put(sub: string, kind: Kind, value: unknown, sourceModified: string) {
    this.items.set(`${sub}/${kind}`, { value, updatedAt: this.now, sourceModified });
  }
  /** What the API does when the user saves on the new site. */
  saveOnNewSite(sub: string, kind: Kind, value: unknown, at: string) { this.items.set(`${sub}/${kind}`, { value, updatedAt: at }); }
}

const T1 = "2026-12-01T00:00:00.000Z";
const T2 = "2026-12-25T00:00:00.000Z";
const jFile = (modified = T1) => ({ content: [{ id: 1, comment: "c", moves: ["3,3", "pass", "2,5"] }], modified });
const sFile = (modified = T1) => ({ content: { highScore: 50, streak: [{ date: "2025-1-2", score: 10 }] }, modified });
const run = (t: MemTarget, users: OldUser[], extra: { write?: boolean; overwrite?: boolean; dir?: Record<string, string[]> } = {}) =>
  migrate({ source: source(users), directory: directory(extra.dir ?? { "a@x": ["s1"] }), target: t, write: extra.write ?? true, overwrite: extra.overwrite });

describe("migrate", () => {
  it("dry run changes nothing", async () => {
    const t = new MemTarget();
    const r = await run(t, [{ email: "a@x", joseki: jFile(), scores: sFile() }], { write: false });
    expect(r.outcomes[0]).toMatchObject({ status: "would_migrate", sub: "s1", joseki: "copy", scores: "copy", endPoints: 1 });
    expect(t.items.size).toBe(0);
  });

  it("writes upgraded data keyed by Cognito id", async () => {
    const t = new MemTarget();
    await run(t, [{ email: "a@x", joseki: jFile(), scores: sFile() }]);
    expect(t.items.get("s1/LIBRARY")!.value).toMatchObject({ version: 4 });
    expect(t.items.get("s1/SCORES")!.value).toEqual({ highScore: 50, days: [{ date: "2025-01-02", score: 10 }] });
  });

  it("re-running is a no-op when nothing changed", async () => {
    const t = new MemTarget();
    await run(t, [{ email: "a@x", joseki: jFile() }]);
    const r = await run(t, [{ email: "a@x", joseki: jFile() }]);
    expect(r.outcomes[0]).toMatchObject({ status: "unchanged", joseki: "up_to_date" });
  });

  it("refreshes a copy when the old site changed it", async () => {
    const t = new MemTarget();
    await run(t, [{ email: "a@x", joseki: jFile(T1) }]);
    const newer = { content: [{ id: 1, comment: "edited", moves: ["3,3"] }], modified: T2 };
    const r = await run(t, [{ email: "a@x", joseki: newer }]);
    expect(r.outcomes[0]).toMatchObject({ status: "migrated", joseki: "refresh" });
    expect(JSON.stringify(t.items.get("s1/LIBRARY")!.value)).toContain("edited");
  });

  it("keeps data saved on the new site", async () => {
    const t = new MemTarget();
    await run(t, [{ email: "a@x", joseki: jFile(T1) }]);
    t.saveOnNewSite("s1", "LIBRARY", { mine: true }, T2);
    const r = await run(t, [{ email: "a@x", joseki: jFile(T1) }]);
    expect(r.outcomes[0]).toMatchObject({ status: "unchanged", joseki: "kept_new" });
    expect(t.items.get("s1/LIBRARY")!.value).toEqual({ mine: true });
  });

  it("reports a conflict when both sides changed, and writes nothing", async () => {
    const t = new MemTarget();
    t.saveOnNewSite("s1", "LIBRARY", { mine: true }, "2026-12-10T00:00:00.000Z");
    const r = await run(t, [{ email: "a@x", joseki: jFile(T2) }]);
    expect(r.outcomes[0]).toMatchObject({ status: "unchanged", joseki: "conflict" });
    expect(r.counts["joseki conflict"]).toBe(1);
    expect(t.items.get("s1/LIBRARY")!.value).toEqual({ mine: true });
  });

  it("can overwrite when asked", async () => {
    const t = new MemTarget();
    t.saveOnNewSite("s1", "LIBRARY", { mine: true }, T2);
    await run(t, [{ email: "a@x", joseki: jFile() }], { overwrite: true });
    expect(t.items.get("s1/LIBRARY")!.value).toMatchObject({ version: 4 });
  });

  it("skips users it can't match or validate", async () => {
    const t = new MemTarget();
    const r = await run(t, [
      { email: "nobody@x", joseki: jFile() },
      { email: "twice@x", joseki: jFile() },
      { email: "bad@x", joseki: { content: { version: 2, groups: "?" }, modified: T1 } },
    ], { dir: { "twice@x": ["a", "b"], "bad@x": ["s2"] } });
    expect(r.outcomes.map((o) => o.status)).toEqual(["skipped", "skipped", "skipped"]);
    expect(t.items.size).toBe(0);
  });

  it("keeps going when one user fails", async () => {
    const t = new MemTarget();
    const flaky: Directory = { subsForEmail: async (e) => { if (e === "boom@x") throw new Error("network"); return ["s9"]; } };
    const r = await migrate({ source: source([{ email: "boom@x", joseki: jFile() }, { email: "ok@x", joseki: jFile() }]), directory: flaky, target: t, write: true });
    expect(r.outcomes.map((o) => o.status)).toEqual(["skipped", "migrated"]);
  });
});

describe("libraryReport", () => {
  it("converts every user in memory and sums up sizes and cases, writing nothing", async () => {
    const { libraryReport } = await import("../src/library-report.js");
    const josekis = [{ id: 1, comment: "a", moves: ["15,3", "13,2"] }, { id: 2, comment: "b", moves: ["3,15", "5,16", "2,13"] }];
    const source = { async *users() {
      yield { email: "a@x", joseki: { content: josekis, modified: "2026-01-01" } };
      yield { email: "b@x", joseki: { content: { version: 99 }, modified: "2026-01-01" } };
      yield { email: "c@x" };
    } };
    const r = await libraryReport(source);
    expect(r.users.map((u) => u.email)).toEqual(["a@x"]);
    expect(r.errors.map((e) => e.email)).toEqual(["b@x"]);
    expect(r.users[0]!.report).toMatchObject({ josekis: 2, positions: 4, endPoints: 2 });
    expect(r.summary).toMatchObject({ users: 1, errors: 1, usersOverLimit: 0 });
  });
});
