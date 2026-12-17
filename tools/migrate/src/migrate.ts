import { upgradeJosekiData, upgradeScores } from "@joseki/core";

/** One user's files from the old S3 bucket. */
export type OldUser = { email: string; joseki?: unknown; scores?: unknown };

export interface Source { users(): AsyncIterable<OldUser> }
/** Cognito lookups: user ids (sub) with this email. */
export interface Directory { subsForEmail(email: string): Promise<string[]> }
export interface Target {
  has(sub: string, kind: "JOSEKI" | "SCORES"): Promise<boolean>;
  put(sub: string, kind: "JOSEKI" | "SCORES", value: unknown): Promise<void>;
}

export type Outcome =
  | { email: string; status: "migrated" | "would_migrate"; sub: string; joseki: number | null; days: number | null }
  | { email: string; status: "skipped"; reason: string };

export type Report = { write: boolean; outcomes: Outcome[]; counts: Record<string, number> };

/**
 * Copy every old user's joseki and scores into the new table, keyed by their
 * Cognito id. Dry run unless `write`. Never overwrites a user who already has
 * data in the new table unless `overwrite`. Each user is validated first; a
 * user whose data can't be upgraded is skipped and reported, never half-written.
 */
export async function migrate(opts: { source: Source; directory: Directory; target: Target; write: boolean; overwrite?: boolean }): Promise<Report> {
  const outcomes: Outcome[] = [];
  for await (const u of opts.source.users()) {
    outcomes.push(await migrateUser(u, opts));
  }
  const counts: Record<string, number> = {};
  for (const o of outcomes) {
    const k = o.status === "skipped" ? `skipped: ${o.reason.split(":")[0]}` : o.status;
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return { write: opts.write, outcomes, counts };
}

async function migrateUser(u: OldUser, opts: { directory: Directory; target: Target; write: boolean; overwrite?: boolean }): Promise<Outcome> {
  const skip = (reason: string): Outcome => ({ email: u.email, status: "skipped", reason });
  if (u.joseki === undefined && u.scores === undefined) return skip("no files");

  const subs = await opts.directory.subsForEmail(u.email);
  if (subs.length === 0) return skip("no Cognito user with this email");
  if (subs.length > 1) return skip(`several Cognito users with this email: ${subs.length}`);
  const sub = subs[0]!;

  let joseki;
  try {
    joseki = u.joseki === undefined ? undefined : upgradeJosekiData(u.joseki);
  } catch (e) {
    return skip(`joseki data invalid: ${(e as Error).message.slice(0, 200)}`);
  }
  const scores = u.scores === undefined ? undefined : upgradeScores(u.scores);

  if (!opts.overwrite) {
    if ((joseki && (await opts.target.has(sub, "JOSEKI"))) || (scores && (await opts.target.has(sub, "SCORES"))))
      return skip("already has data in the new table");
  }

  if (opts.write) {
    if (joseki) await opts.target.put(sub, "JOSEKI", joseki);
    if (scores) await opts.target.put(sub, "SCORES", scores);
  }
  return {
    email: u.email,
    status: opts.write ? "migrated" : "would_migrate",
    sub,
    joseki: joseki ? joseki.groups.reduce((n, g) => n + g.josekis.length, 0) : null,
    days: scores ? scores.days.length : null,
  };
}
