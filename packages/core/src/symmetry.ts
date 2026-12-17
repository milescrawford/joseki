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
