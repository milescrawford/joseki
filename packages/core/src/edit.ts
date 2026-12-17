import { isAuto, type Move } from "./moves.js";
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
