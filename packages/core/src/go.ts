import { BOARD_SIZE } from "./moves.js";

export type Color = "B" | "W";
export const other = (c: Color): Color => (c === "B" ? "W" : "B");

export type Point = { x: number; y: number };
export type PlayResult =
  | { ok: true; captured: Point[] }
  | { ok: false; reason: "out_of_bounds" | "occupied" | "suicide" | "ko" };

type Grid = (Color | null)[];

/**
 * A minimal Go position tracker: captures, no suicide, simple ko.
 * Immutable snapshots are kept so moves can be undone.
 */
export class Game {
  private history: { grid: Grid; turn: Color }[];

  constructor(public readonly size = BOARD_SIZE) {
    this.history = [{ grid: new Array(size * size).fill(null), turn: "B" }];
  }

  private get top() {
    return this.history[this.history.length - 1]!;
  }

  get turn(): Color {
    return this.top.turn;
  }

  get moveCount(): number {
    return this.history.length - 1;
  }

  at(x: number, y: number): Color | null {
    return this.top.grid[y * this.size + x] ?? null;
  }

  /** All stones on the board. */
  stones(): (Point & { c: Color })[] {
    const out: (Point & { c: Color })[] = [];
    this.top.grid.forEach((c, i) => {
      if (c) out.push({ x: i % this.size, y: Math.floor(i / this.size), c });
    });
    return out;
  }

  isValid(x: number, y: number, color: Color = this.turn): boolean {
    return this.tryPlay(x, y, color).result.ok;
  }

  play(x: number, y: number, color: Color = this.turn): PlayResult {
    const { result, grid } = this.tryPlay(x, y, color);
    if (result.ok) this.history.push({ grid: grid!, turn: other(color) });
    return result;
  }

  pass(color: Color = this.turn): void {
    this.history.push({ grid: [...this.top.grid], turn: other(color) });
  }

  /**
   * The position as a string: every point (. B W) plus the side to move.
   * Two move orders that reach the same stones with the same side to move get the same key.
   */
  key(): string {
    return this.top.grid.map((c) => c ?? ".").join("") + this.top.turn;
  }

  /** An independent copy, history included (for ko). */
  clone(): Game {
    const g = new Game(this.size);
    g.history = [...this.history];
    return g;
  }

  /** Undo the last move or pass. */
  undo(): void {
    if (this.history.length > 1) this.history.pop();
  }

  private inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.size && y < this.size;
  }

  private neighbors(i: number): number[] {
    const x = i % this.size;
    const y = Math.floor(i / this.size);
    const out: number[] = [];
    if (x > 0) out.push(i - 1);
    if (x < this.size - 1) out.push(i + 1);
    if (y > 0) out.push(i - this.size);
    if (y < this.size - 1) out.push(i + this.size);
    return out;
  }

  /** The group containing i and whether it has any liberty. */
  private group(grid: Grid, i: number): { stones: number[]; free: boolean } {
    const color = grid[i];
    const seen = new Set([i]);
    const stack = [i];
    let free = false;
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of this.neighbors(cur)) {
        if (grid[n] === null) free = true;
        else if (grid[n] === color && !seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    return { stones: [...seen], free };
  }

  private tryPlay(x: number, y: number, color: Color): { result: PlayResult; grid?: Grid } {
    if (!this.inBounds(x, y)) return { result: { ok: false, reason: "out_of_bounds" } };
    const i = y * this.size + x;
    if (this.top.grid[i] !== null) return { result: { ok: false, reason: "occupied" } };

    const grid = [...this.top.grid];
    grid[i] = color;
    const captured: Point[] = [];
    for (const n of this.neighbors(i)) {
      if (grid[n] === other(color)) {
        const g = this.group(grid, n);
        if (!g.free) {
          for (const s of g.stones) {
            grid[s] = null;
            captured.push({ x: s % this.size, y: Math.floor(s / this.size) });
          }
        }
      }
    }
    if (!this.group(grid, i).free) return { result: { ok: false, reason: "suicide" } };

    const prev = this.history[this.history.length - 2];
    if (prev && prev.grid.every((c, k) => c === grid[k])) {
      return { result: { ok: false, reason: "ko" } };
    }
    return { result: { ok: true, captured }, grid };
  }
}
