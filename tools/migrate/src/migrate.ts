import { gzipSync } from "node:zlib";
import { upgradeJosekiData, upgradeScores } from "@joseki/core";

/** Same limit as apps/api/src/store.ts (DynamoDB items max out at 400 KB). */
const MAX_STORED_BYTES = 380_000;

/** Item kinds this tool writes: the joseki graph (format 4) and the score history. */
export type Kind = "LIBRARY" | "SCORES";

/** One old file: its parsed content and when it last changed in S3. */
export type OldFile = { content: unknown; modified: string };
/** One user's files from the old S3 bucket. */
export type OldUser = { email: string; joseki?: OldFile; scores?: OldFile };

export interface Source { users(): AsyncIterable<OldUser> }
/** Cognito lookups: user ids (sub) with this email. */
export interface Directory { subsForEmail(email: string): Promise<string[]> }

/**
 * What the new table holds for a user. `sourceModified` is set only on items
 * this tool wrote; the API's saves replace the item without it, so its absence
 * means the user has saved on the new site.
 */
export type TargetItem = { updatedAt: string; sourceModified?: string };
export interface Target {
  get(sub: string, kind: Kind): Promise<TargetItem | undefined>;
  put(sub: string, kind: Kind, value: unknown, sourceModified: string): Promise<void>;
}

/**
 * Per file:
 *  - copy:       nothing in the new table yet
 *  - refresh:    our earlier copy, and the old file changed since
 *  - up_to_date: our earlier copy, old file unchanged
 *  - kept_new:   the user has saved on the new site; old file unchanged since then
 *  - conflict:   the user saved on the new site AND the old file changed after that; nothing written, needs a look
 */
export type Action = "copy" | "refresh" | "up_to_date" | "kept_new" | "conflict" | "overwrite";

export type Outcome =
  | { email: string; status: "migrated" | "would_migrate" | "unchanged"; sub: string; joseki?: Action; scores?: Action; endPoints: number | null; bytes: number }
  | { email: string; status: "skipped"; reason: string };

export type Report = { write: boolean; outcomes: Outcome[]; counts: Record<string, number> };

const WRITES: Action[] = ["copy", "refresh", "overwrite"];

/**
 * Copy (or re-sync) every old user's joseki (converted to the format 4 graph) and scores into the new table,
 * keyed by their Cognito id. Safe to run repeatedly: before cutover, right
 * after, and again once DNS settles. Dry run unless `write`. Data saved on the
 * new site is never replaced unless `overwrite`.
 */
export async function migrate(opts: { source: Source; directory: Directory; target: Target; write: boolean; overwrite?: boolean }): Promise<Report> {
  const outcomes: Outcome[] = [];
  for await (const u of opts.source.users()) {
    try {
      outcomes.push(await migrateUser(u, opts));
    } catch (e) {
      // One user's failure (e.g. a network error) must not stop the rest.
      outcomes.push({ email: u.email, status: "skipped", reason: `error: ${(e as Error).message.slice(0, 200)}` });
    }
  }
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
  for (const o of outcomes) {
    if (o.status === "skipped") bump(`skipped: ${o.reason.split(":")[0]}`);
    else {
      bump(o.status);
      if (o.joseki) bump(`joseki ${o.joseki}`);
      if (o.scores) bump(`scores ${o.scores}`);
    }
  }
  counts.largestCompressedBytes = Math.max(0, ...outcomes.flatMap((o) => ("bytes" in o ? [o.bytes] : [])));
  return { write: opts.write, outcomes, counts };
}

function decide(item: TargetItem | undefined, file: OldFile, overwrite?: boolean): Action {
  if (!item) return "copy";
  if (overwrite) return "overwrite";
  if (item.sourceModified !== undefined) return file.modified > item.sourceModified ? "refresh" : "up_to_date";
  return file.modified > item.updatedAt ? "conflict" : "kept_new";
}

async function migrateUser(u: OldUser, opts: { directory: Directory; target: Target; write: boolean; overwrite?: boolean }): Promise<Outcome> {
  const skip = (reason: string): Outcome => ({ email: u.email, status: "skipped", reason });
  if (!u.joseki && !u.scores) return skip("no files");

  const subs = await opts.directory.subsForEmail(u.email);
  if (subs.length === 0) return skip("no Cognito user with this email");
  if (subs.length > 1) return skip(`several Cognito users with this email: ${subs.length}`);
  const sub = subs[0]!;

  let joseki;
  try {
    joseki = u.joseki && upgradeJosekiData(u.joseki.content);
  } catch (e) {
    return skip(`joseki data invalid: ${(e as Error).message.slice(0, 200)}`);
  }
  const scores = u.scores && upgradeScores(u.scores.content);
  const bytes = joseki ? gzipSync(JSON.stringify(joseki)).byteLength : 0;
  if (bytes > MAX_STORED_BYTES) return skip(`too large: ${bytes} bytes compressed`);

  const jAction = u.joseki && decide(await opts.target.get(sub, "LIBRARY"), u.joseki, opts.overwrite);
  const sAction = u.scores && decide(await opts.target.get(sub, "SCORES"), u.scores, opts.overwrite);
  const writes = [jAction, sAction].some((a) => a && WRITES.includes(a));

  if (opts.write) {
    if (joseki && jAction && WRITES.includes(jAction)) await opts.target.put(sub, "LIBRARY", joseki, u.joseki!.modified);
    if (scores && sAction && WRITES.includes(sAction)) await opts.target.put(sub, "SCORES", scores, u.scores!.modified);
  }
  return {
    email: u.email,
    status: !writes ? "unchanged" : opts.write ? "migrated" : "would_migrate",
    sub,
    ...(jAction ? { joseki: jAction } : {}),
    ...(sAction ? { scores: sAction } : {}),
    endPoints: joseki ? joseki.positions.filter((p) => p.end).length : null,
    bytes,
  };
}
