import { Game } from "./go.js";
import { isAuto, parseLegacyMove, type Move } from "./moves.js";
import { MoveSchema } from "./schema.js";
import type { Joseki, JosekiData, Settings } from "./schema.js";

/** Setup stones may only begin a joseki, unless the user turned that rule off. */
export function canAddAutoStone(moves: readonly Move[], settings: Settings): boolean {
  return settings.allowUnrestrictedAutoStones || moves.every(isAuto);
}

/** A pass can't be the first setup move or the first normal move. */
export function canAddPass(moves: readonly Move[], auto: boolean): boolean {
  return moves.some((m) => isAuto(m) === auto);
}

/** The number shown on each normal stone (setup stones are unnumbered). */
export function moveNumbers(moves: readonly Move[]): (number | null)[] {
  let n = 0;
  return moves.map((m) => (isAuto(m) ? null : ++n));
}

export function nextJosekiId(data: JosekiData): number {
  return Math.max(0, ...data.groups.flatMap((g) => g.josekis.map((j) => j.id))) + 1;
}

export function nextGroupId(data: JosekiData): number {
  return Math.max(0, ...data.groups.map((g) => g.id)) + 1;
}

export function newJoseki(data: JosekiData): Joseki {
  return { id: nextJosekiId(data), comment: "", moves: [], enabled: true };
}

const countAll = (d: JosekiData) => d.groups.reduce((n, g) => n + g.josekis.length, 0);
const countEnabled = (d: JosekiData) =>
  d.groups.reduce((n, g) => n + (g.enabled ? g.josekis.filter((j) => j.enabled).length : 0), 0);

const findJoseki = (d: JosekiData, id: number) => {
  for (const g of d.groups) {
    const j = g.josekis.find((x) => x.id === id);
    if (j) return { group: g, joseki: j };
  }
  return undefined;
};

/** Why a joseki can't be deleted, or null if it can. Practice needs at least one enabled joseki. */
export function deleteJosekiBlocker(d: JosekiData, id: number): string | null {
  const found = findJoseki(d, id);
  if (!found) return "No joseki selected";
  if (countAll(d) <= 1) return "Can't remove the last joseki";
  if (found.group.enabled && found.joseki.enabled && countEnabled(d) <= 1) return "Can't delete the last enabled joseki";
  return null;
}

/** Save a joseki into a group (moving it if needed). New or moved joseki go first. Returns new data. */
export function saveJoseki(d: JosekiData, joseki: Joseki, groupId: number): JosekiData {
  const comment = joseki.comment.trim() || `#${joseki.id}`;
  const saved = { ...joseki, comment };
  return {
    ...d,
    groups: d.groups.map((g) => {
      const idx = g.josekis.findIndex((j) => j.id === joseki.id);
      if (g.id === groupId) {
        if (idx >= 0) return { ...g, josekis: g.josekis.map((j) => (j.id === joseki.id ? saved : j)) };
        return { ...g, josekis: [saved, ...g.josekis] };
      }
      return idx >= 0 ? { ...g, josekis: g.josekis.filter((j) => j.id !== joseki.id) } : g;
    }),
  };
}

export function deleteJoseki(d: JosekiData, id: number): JosekiData {
  const blocker = deleteJosekiBlocker(d, id);
  if (blocker) throw new Error(blocker);
  return { ...d, groups: d.groups.map((g) => ({ ...g, josekis: g.josekis.filter((j) => j.id !== id) })) };
}

/** Why a joseki can't be toggled, or null. At least one joseki must stay enabled. */
export function toggleJosekiBlocker(d: JosekiData, id: number): string | null {
  const found = findJoseki(d, id);
  if (!found) return "No joseki selected";
  if (found.joseki.enabled && found.group.enabled && countEnabled(d) <= 1) return "At least one joseki must be enabled";
  return null;
}

export function toggleJoseki(d: JosekiData, id: number): JosekiData {
  const blocker = toggleJosekiBlocker(d, id);
  if (blocker) throw new Error(blocker);
  return {
    ...d,
    groups: d.groups.map((g) => ({
      ...g,
      josekis: g.josekis.map((j) => (j.id === id ? { ...j, enabled: !j.enabled } : j)),
    })),
  };
}

/** Why a group name is invalid, or null. Names are trimmed and unique (ignoring case). */
export function groupNameProblem(d: JosekiData, name: string, exceptId?: number): string | null {
  const n = name.trim();
  if (!n) return "Group name can't be blank";
  if (d.groups.some((g) => g.id !== exceptId && g.name.toLowerCase() === n.toLowerCase())) return `${n} already exists`;
  return null;
}

export function addGroup(d: JosekiData, name: string): JosekiData {
  const problem = groupNameProblem(d, name);
  if (problem) throw new Error(problem);
  return { ...d, groups: [...d.groups, { id: nextGroupId(d), name: name.trim(), enabled: true, josekis: [] }] };
}

export function renameGroup(d: JosekiData, id: number, name: string): JosekiData {
  const problem = groupNameProblem(d, name, id);
  if (problem) throw new Error(problem);
  return { ...d, groups: d.groups.map((g) => (g.id === id ? { ...g, name: name.trim() } : g)) };
}

/** Why a group can't be toggled, or null. At least one joseki must stay enabled. */
export function toggleGroupBlocker(d: JosekiData, id: number): string | null {
  const g = d.groups.find((x) => x.id === id);
  if (!g) return "No group selected";
  if (g.enabled && countEnabled({ ...d, groups: d.groups.filter((x) => x.id !== id) }) === 0)
    return "At least one joseki must remain enabled";
  return null;
}

export function toggleGroup(d: JosekiData, id: number): JosekiData {
  const blocker = toggleGroupBlocker(d, id);
  if (blocker) throw new Error(blocker);
  return { ...d, groups: d.groups.map((g) => (g.id === id ? { ...g, enabled: !g.enabled } : g)) };
}

/** Why a group can't be deleted, or null. Deleting a group deletes its joseki. */
export function deleteGroupBlocker(d: JosekiData, id: number): string | null {
  const rest = { ...d, groups: d.groups.filter((g) => g.id !== id) };
  if (rest.groups.length === 0) return "Can't delete the last group";
  if (countEnabled(rest) === 0) return "Can't delete the group holding the last enabled joseki";
  return null;
}

export function deleteGroup(d: JosekiData, id: number): JosekiData {
  const blocker = deleteGroupBlocker(d, id);
  if (blocker) throw new Error(blocker);
  return { ...d, groups: d.groups.filter((g) => g.id !== id) };
}

/**
 * The square part of the board to show in a joseki's thumbnail: the stones'
 * bounding box plus a margin, snapped to the edge when close, made square.
 */
export function thumbnailView(moves: readonly Move[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = 18, minY = 18, maxX = 0, maxY = 0;
  for (const m of moves) {
    if (m.kind !== "play") continue;
    minX = Math.min(minX, m.x); minY = Math.min(minY, m.y);
    maxX = Math.max(maxX, m.x); maxY = Math.max(maxY, m.y);
  }
  if (minX > maxX) return { minX: 0, minY: 0, maxX: 18, maxY: 18 };
  minX = minX < 5 ? 0 : minX - 1;
  minY = minY < 5 ? 0 : minY - 1;
  maxX = maxX > 13 ? 18 : maxX + 1;
  maxY = maxY > 13 ? 18 : maxY + 1;
  const w = maxX - minX, h = maxY - minY, side = Math.max(w, h);
  if (w > h) {
    if (maxY === 18 || minY + side > 18) minY = Math.max(0, maxY - side);
    else maxY = minY + side;
  } else if (h > w) {
    if (maxX === 18 || minX + side > 18) minX = Math.max(0, maxX - side);
    else maxX = minX + side;
  }
  return { minX, minY, maxX, maxY };
}

/** Replay moves on a fresh board; stops at the first illegal move. Colors alternate starting with black. */
export function replay(moves: readonly Move[]): { game: Game; applied: number } {
  const game = new Game();
  let applied = 0;
  for (const m of moves) {
    if (m.kind === "pass") game.pass();
    else if (!game.play(m.x, m.y).ok) break;
    applied++;
  }
  return { game, applied };
}

/** Moves from an editor link (?moves=...): new JSON move objects or the old "x,y,auto" strings. */
export function parseMovesParam(raw: string): Move[] {
  const list = JSON.parse(raw) as unknown[];
  return list.map((m) => {
    if (typeof m === "string") return parseLegacyMove(m);
    return MoveSchema.parse(m);
  });
}
