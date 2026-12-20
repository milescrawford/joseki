import { MAX, type Move } from "./moves.js";

export type Transform = (x: number, y: number) => [number, number];

/** Flip top to bottom. */
export const flipVertical: Transform = (x, y) => [x, MAX - y];
/** Flip left to right. */
export const flipHorizontal: Transform = (x, y) => [MAX - x, y];
/** Reflect across the anti-diagonal (top-right to bottom-left). */
export const flipAntiDiagonal: Transform = (x, y) => [MAX - y, MAX - x];

export function transformMoves(moves: readonly Move[], t: Transform): Move[] {
  return moves.map((m) => {
    if (m.kind === "pass") return { ...m };
    const [x, y] = t(m.x, m.y);
    return { ...m, x, y };
  });
}

/**
 * All 8 symmetries of a sequence (duplicates possible for symmetric ones),
 * built the same way the original app did: vertical, then horizontal,
 * then anti-diagonal, each applied to everything so far.
 */
export function allSymmetries(moves: readonly Move[]): Move[][] {
  let out: Move[][] = [moves.map((m) => ({ ...m }))];
  out = out.concat(out.map((s) => transformMoves(s, flipVertical)));
  out = out.concat(out.map((s) => transformMoves(s, flipHorizontal)));
  out = out.concat(out.map((s) => transformMoves(s, flipAntiDiagonal)));
  return out;
}

/** Sort order for canonical orientation: by row, then right to left, so the top-right corner comes first. Passes last. */
function compareMoves(a: Move, b: Move): number {
  if (a.kind === "pass" || b.kind === "pass") return (a.kind === "pass" ? 1 : 0) - (b.kind === "pass" ? 1 : 0);
  return a.y - b.y || (MAX - a.x) - (MAX - b.x);
}

function compareSequences(a: readonly Move[], b: readonly Move[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = compareMoves(a[i]!, b[i]!);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

/**
 * Whether a line uses more than one corner: some stone lies outside the 10x10
 * corner area of its first stone (the corner nearest it). Such whole-board
 * (fuseki) lines are not rotated.
 */
export function isWholeBoard(moves: readonly Move[]): boolean {
  const first = moves.find((m) => m.kind === "play");
  if (!first || first.kind !== "play") return false;
  const right = first.x >= 9;
  const top = first.y <= 9;
  return moves.some((m) => m.kind === "play" && ((right ? m.x < 9 : m.x > 9) || (top ? m.y > 9 : m.y < 9)));
}

/**
 * The line in canonical orientation: of its 8 symmetries, the one whose move
 * sequence sorts first, which puts the first stone in the top-right corner.
 * Lines that share a prefix that breaks symmetry get the same orientation, so
 * they merge. Whole-board lines are returned unchanged.
 */
export function canonicalOrientation(moves: readonly Move[]): Move[] {
  if (isWholeBoard(moves)) return moves.map((m) => ({ ...m }));
  return allSymmetries(moves).sort(compareSequences)[0]!;
}
