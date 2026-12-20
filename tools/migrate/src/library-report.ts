import { gzipSync } from "node:zlib";
import { upgradeToV3, upgradeWithReport, type ConversionReport } from "@joseki/core";
import type { Source } from "./migrate.js";

/** Same limit as apps/api/src/store.ts (DynamoDB items max out at 400 KB). */
const MAX_STORED_BYTES = 380_000;

export type UserLibrary = {
  email: string;
  /** Sizes of the stored item today (version 3) and after conversion (version 4). */
  v3: { json: number; gzip: number };
  v4: { json: number; gzip: number };
  report: ConversionReport;
};

export type LibraryReport = {
  users: UserLibrary[];
  errors: { email: string; error: string }[];
  summary: Record<string, unknown>;
};

const size = (v: unknown) => {
  const json = JSON.stringify(v);
  return { json: Buffer.byteLength(json), gzip: gzipSync(json).byteLength };
};

/**
 * Read-only: convert every user's joseki to the version 4 graph in memory and
 * report sizes and every case the conversion had to decide. Writes nothing and
 * needs no Cognito or table access.
 */
export async function libraryReport(source: Source): Promise<LibraryReport> {
  const users: UserLibrary[] = [];
  const errors: { email: string; error: string }[] = [];
  for await (const u of source.users()) {
    if (!u.joseki) continue;
    try {
      const v3 = upgradeToV3(u.joseki.content);
      const { data: library, report } = upgradeWithReport(u.joseki.content);
      users.push({ email: u.email, v3: size(v3), v4: size(library), report: report! });
    } catch (e) {
      errors.push({ email: u.email, error: (e as Error).message.slice(0, 300) });
    }
  }
  return { users, errors, summary: summarize(users, errors.length) };
}

function summarize(users: UserLibrary[], errors: number) {
  const sum = (f: (u: UserLibrary) => number) => users.reduce((n, u) => n + f(u), 0);
  const max = (f: (u: UserLibrary) => number) => Math.max(0, ...users.map(f));
  const withAny = (f: (r: ConversionReport) => unknown[] | number) =>
    users.filter((u) => { const v = f(u.report); return Array.isArray(v) ? v.length > 0 : v > 0; }).length;
  const total = (f: (r: ConversionReport) => unknown[] | number) =>
    sum((u) => { const v = f(u.report); return Array.isArray(v) ? v.length : v; });
  const largest = [...users].sort((a, b) => b.v4.gzip - a.v4.gzip).slice(0, 5)
    .map((u) => ({ josekis: u.report.josekis, positions: u.report.positions, v3: u.v3, v4: u.v4 }));
  return {
    users: users.length,
    errors,
    josekis: sum((u) => u.report.josekis),
    positions: sum((u) => u.report.positions),
    endPoints: sum((u) => u.report.endPoints),
    largestV3Gzip: max((u) => u.v3.gzip),
    largestV4Gzip: max((u) => u.v4.gzip),
    largestV4Json: max((u) => u.v4.json),
    totalV3Gzip: sum((u) => u.v3.gzip),
    totalV4Gzip: sum((u) => u.v4.gzip),
    usersSmallerAfter: users.filter((u) => u.v4.gzip < u.v3.gzip).length,
    usersOverLimit: users.filter((u) => u.v4.gzip > MAX_STORED_BYTES).length,
    largest,
    cases: {
      mergedDuplicates: { users: withAny((r) => r.mergedDuplicates), total: total((r) => r.mergedDuplicates) },
      wholeBoard: { users: withAny((r) => r.wholeBoard), total: total((r) => r.wholeBoard) },
      turnedOff: { users: users.filter((u) => u.report.turnedOff > 0).length, total: sum((u) => u.report.turnedOff) },
      groupNamesKept: { users: withAny((r) => r.groupNamesKept), total: total((r) => r.groupNamesKept) },
      groupNamesOnEndPoints: { users: withAny((r) => r.groupNamesOnEndPoints), total: total((r) => r.groupNamesOnEndPoints) },
      groupNamesDropped: { users: withAny((r) => r.groupNamesDropped), total: total((r) => r.groupNamesDropped) },
      groupNamesClashing: { users: withAny((r) => r.groupNamesClashing), total: total((r) => r.groupNamesClashing) },
      midLineSetupStones: { users: withAny((r) => r.midLineSetupStones), total: total((r) => r.midLineSetupStones) },
      setupStartsOnEndPoints: { users: withAny((r) => r.setupStartsOnEndPoints), total: total((r) => r.setupStartsOnEndPoints) },
      emptyJosekis: { users: withAny((r) => r.emptyJosekis), total: total((r) => r.emptyJosekis) },
      truncatedIllegal: { users: withAny((r) => r.truncated.filter((t) => t.reason === "illegal")), total: total((r) => r.truncated.filter((t) => t.reason === "illegal")) },
      truncatedRepeats: { users: withAny((r) => r.truncated.filter((t) => t.reason === "repeats")), total: total((r) => r.truncated.filter((t) => t.reason === "repeats")) },
    },
  };
}
