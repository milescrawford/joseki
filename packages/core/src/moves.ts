/** Board size. Joseki Cat always uses a full 19x19 board. */
export const BOARD_SIZE = 19;
export const MAX = BOARD_SIZE - 1;

/**
 * One step of a joseki. `x` is the column (0 = left), `y` the row (0 = top).
 * `auto` marks a setup stone or pass that the app plays for the player.
 */
export type Move =
  | { kind: "play"; x: number; y: number; auto?: boolean }
  | { kind: "pass"; auto?: boolean };

export const play = (x: number, y: number, auto = false): Move =>
  auto ? { kind: "play", x, y, auto: true } : { kind: "play", x, y };

export const pass = (auto = false): Move =>
  auto ? { kind: "pass", auto: true } : { kind: "pass" };

export const isAuto = (m: Move): boolean => m.auto === true;

/** Stable string key for a move, used for tree lookups and equality. */
export function moveKey(m: Move): string {
  const a = isAuto(m) ? "a" : "n";
  return m.kind === "pass" ? `p:${a}` : `${m.x},${m.y}:${a}`;
}

export function sameMove(a: Move, b: Move): boolean {
  return moveKey(a) === moveKey(b);
}

/**
 * Parse the legacy v2 string format: "x,y,auto" or "p,auto".
 * Also accepts the pre-v2 formats "x,y" and "pass".
 */
export function parseLegacyMove(s: string): Move {
  if (s === "pass") return pass(false);
  const parts = s.split(",");
  if (parts[0] === "p") return pass(parts[1] === "true");
  const x = Number.parseInt(parts[0] ?? "", 10);
  const y = Number.parseInt(parts[1] ?? "", 10);
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new Error(`Bad legacy move: ${JSON.stringify(s)}`);
  }
  return play(x, y, parts[2] === "true");
}

/** Board coordinate label, e.g. (3, 15) -> "D4". Skips the letter I. */
export function coordLabel(x: number, y: number): string {
  const letters = "ABCDEFGHJKLMNOPQRST";
  return `${letters[x]}${BOARD_SIZE - y}`;
}
