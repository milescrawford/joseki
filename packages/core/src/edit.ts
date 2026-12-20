import { after, indexLibrary, parseStoredMove, storeMove, type LibraryIndex } from "./library.js";
import type { Move } from "./moves.js";
import type { Library, Position } from "./schema.js";

/*
 * Editing the joseki graph (spec: "Joseki graph", Editor). Every function takes
 * a library and returns a new one; positions are named by their stable ids.
 */

export class EditError extends Error {}

const indexOf = (lib: Library, id: string): number => {
  const i = lib.positions.findIndex((p) => p.id === id);
  if (i < 0) throw new EditError(`No position ${id}`);
  return i;
};

/** The default name of a start or end point that hasn't been named. */
export const defaultName = (id: string) => `#${id}`;

/**
 * Play `move` from position `fromId`. An existing move is just followed; a move that reaches a
 * position already in the library links to it (a transposition; nothing is copied); otherwise a new
 * position is created. Throws EditError if the move is illegal or would repeat a position on the way
 * to it (the graph never loops).
 */
export function playMove(lib: Library, fromId: string, move: Move): { library: Library; position: string; created: boolean } {
  const index = indexLibrary(lib);
  const from = indexOf(lib, fromId);
  const s = storeMove(move);
  const existing = index.children[from]!.find((e) => storeMove(e.move) === s);
  if (existing) return { library: lib, position: lib.positions[existing.to]!.id, created: false };

  const g = after(index.games[from]!, move);
  if (!g) throw new EditError("That move isn't legal here.");
  const target = index.byKey.get(g.key());
  if (target !== undefined) {
    if (target === 0 || reaches(index, target, from)) throw new EditError("That move repeats an earlier position.");
    return { library: { ...lib, moves: [...lib.moves, [from, target, s]] }, position: lib.positions[target]!.id, created: false };
  }
  const id = String(lib.nextId);
  return {
    library: { ...lib, nextId: lib.nextId + 1, positions: [...lib.positions, { id }], moves: [...lib.moves, [from, lib.positions.length, s]] },
    position: id,
    created: true,
  };
}

function reaches(index: LibraryIndex, from: number, target: number): boolean {
  const stack = [from];
  const seen = new Set<number>();
  while (stack.length) {
    const i = stack.pop()!;
    if (i === target) return true;
    if (seen.has(i)) continue;
    seen.add(i);
    for (const e of index.children[i]!) stack.push(e.to);
  }
  return false;
}

function update(lib: Library, id: string, f: (p: Position) => Position): Library {
  const i = indexOf(lib, id);
  const positions = [...lib.positions];
  const next = f({ ...positions[i]! });
  // Names belong to start and end points only.
  if (!next.start && !next.end) delete next.name;
  else if (!next.name) next.name = defaultName(id);
  positions[i] = next;
  return { ...lib, positions };
}

/** Practice may begin here. The root is always a start point; a start point can't also be an end point. */
export function setStart(lib: Library, id: string, on: boolean): Library {
  if (indexOf(lib, id) === 0 && !on) throw new EditError("The empty board is always a start point.");
  return update(lib, id, (p) => {
    if (on && p.end) throw new EditError("A position can't be both a start point and an end point.");
    if (on) p.start = true;
    else delete p.start;
    return p;
  });
}

/** Reaching this position counts as a success. The empty board can't be an end point. */
export function setEnd(lib: Library, id: string, on: boolean): Library {
  if (indexOf(lib, id) === 0 && on) throw new EditError("The empty board can't be an end point.");
  return update(lib, id, (p) => {
    if (on && p.start) throw new EditError("A position can't be both a start point and an end point.");
    if (on) p.end = true;
    else delete p.end;
    return p;
  });
}


/** Rename a start or end point; an empty name goes back to the default. */
export function setName(lib: Library, id: string, name: string): Library {
  return update(lib, id, (p) => {
    if (!p.start && !p.end) throw new EditError("Only start and end points have names.");
    const trimmed = name.trim();
    if (trimmed) p.name = trimmed;
    else delete p.name;
    return p;
  });
}

/** Notes on any position; empty removes them. */
export function setComment(lib: Library, id: string, comment: string): Library {
  return update(lib, id, (p) => {
    if (comment.trim()) p.comment = comment;
    else delete p.comment;
    return p;
  });
}

/** What deleting the move `move` from `fromId` would remove: the positions left unreachable, and how many are end points. */
export function deleteImpact(lib: Library, fromId: string, move: Move): { positions: number; endPoints: number } {
  const gone = unreachableAfterDelete(lib, indexOf(lib, fromId), storeMove(move));
  return { positions: gone.size, endPoints: [...gone].filter((i) => lib.positions[i]!.end).length };
}

function unreachableAfterDelete(lib: Library, from: number, s: string): Set<number> {
  const children: number[][] = lib.positions.map(() => []);
  for (const [f, t, m] of lib.moves) if (!(f === from && m === s)) children[f]!.push(t);
  const seen = new Set<number>([0]);
  const stack = [0];
  while (stack.length) for (const t of children[stack.pop()!]!) if (!seen.has(t)) (seen.add(t), stack.push(t));
  return new Set(lib.positions.map((_, i) => i).filter((i) => !seen.has(i)));
}

/** Remove a move. Positions left unreachable are deleted with it (ids are never reused). */
export function deleteMove(lib: Library, fromId: string, move: Move): Library {
  const from = indexOf(lib, fromId);
  const s = storeMove(move);
  if (!lib.moves.some(([f, , m]) => f === from && m === s)) throw new EditError("No such move.");
  const gone = unreachableAfterDelete(lib, from, s);
  const newIndex = new Map<number, number>();
  const positions = lib.positions.filter((_, i) => {
    if (gone.has(i)) return false;
    newIndex.set(i, newIndex.size);
    return true;
  });
  const moves = lib.moves
    .filter(([f, t, m]) => !(f === from && m === s) && !gone.has(f) && !gone.has(t))
    .map(([f, t, m]) => [newIndex.get(f)!, newIndex.get(t)!, m] as [number, number, string]);
  return { ...lib, positions, moves };
}

/** Moves from the empty board to a position, along its first parents. */
export function pathTo(index: LibraryIndex, id: string): Move[] {
  let i = indexOf(index.library, id);
  const path: Move[] = [];
  while (i !== 0) {
    const { from, move } = index.parents[i]![0]!;
    path.unshift(move);
    i = from;
  }
  return path;
}

/** The ids of the positions along `pathTo`, from the empty board to `id` itself. */
export function linePositions(index: LibraryIndex, id: string): string[] {
  let i = indexOf(index.library, id);
  const line = [id];
  while (i !== 0) {
    i = index.parents[i]![0]!.from;
    line.unshift(index.library.positions[i]!.id);
  }
  return line;
}

/**
 * A likely mistake: a position that isn't an end point and has no moves into switched-on positions.
 * Practice counts reaching it as a success.
 */
export function isDeadEnd(index: LibraryIndex, id: string): boolean {
  const i = indexOf(index.library, id);
  const p = index.library.positions[i]!;
  return i !== 0 && !p.end && index.children[i]!.length === 0;
}

/** Named start and end points, for jumping to them in the editor. */
export function namedPoints(lib: Library): { id: string; name: string; start: boolean; end: boolean }[] {
  return lib.positions.flatMap((p) => (p.name ? [{ id: p.id, name: p.name, start: !!p.start, end: !!p.end }] : []));
}


/**
 * The part of the board a thumbnail shows: a square around the stones, widened to the edge when
 * they are near it (as the old site's joseki cards did). No stones: the whole board.
 */
export function thumbnailView(stones: readonly { x: number; y: number }[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = 18, minY = 18, maxX = 0, maxY = 0;
  for (const s of stones) {
    minX = Math.min(minX, s.x); minY = Math.min(minY, s.y);
    maxX = Math.max(maxX, s.x); maxY = Math.max(maxY, s.y);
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
