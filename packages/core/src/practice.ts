import { other, type Color, type Game, type Point } from "./go.js";
import { indexLibrary, storeMove, type LibraryIndex } from "./library.js";
import { MAX, type Move } from "./moves.js";
import type { Library } from "./schema.js";

/*
 * Practice on the version 4 graph (spec: "Joseki graph", Practice).
 *
 * A round picks a selected start point, one of the 8 board symmetries and who
 * moves first, then walks the graph: the player's move must match an enabled
 * move, and the app answers with a random one. The player is always black: when
 * the player's side is white in the library, every stone is shown with colors
 * swapped. Everything shown (stones, moves, expected moves) is in display
 * coordinates; ids and `libraryMove` are in the library's own.
 */

export type PracticeEvent =
  /** The start position, shown all at once; `last` is the move that led to it, if it is a stone still on the board. */
  | { type: "position"; stones: ShownStone[]; last?: Point }
  | { type: "stone"; color: Color; x: number; y: number; captured: Point[] }
  | { type: "pass"; color: Color }
  /** The round succeeded at position `id` (an end point's id is the joseki's id for stats). */
  | { type: "success"; id: string; name?: string; playerMoves: number }
  /**
   * The player left the library. `at` is the position before the move and `libraryMove` the move
   * in library coordinates (for "open in editor"); `expected` are the moves that were correct.
   */
  | { type: "fail" | "false_start"; move: Move; expected: Move[]; at: string; libraryMove: Move };

export type PracticeStatus = "playing" | "success" | "fail" | "false_start";

/** A stone on the board as the UI shows it. */
export type ShownStone = Point & { c: Color };

/**
 * The board the player sees after one more event is shown. Practice methods apply all their moves
 * at once; the UI replays the events with delays, so it draws from this instead of the live game.
 */
export function showEvent(stones: ShownStone[], e: PracticeEvent): ShownStone[] {
  if (e.type === "position") return e.stones;
  if (e.type !== "stone") return stones;
  const gone = new Set(e.captured.map((p) => `${p.x},${p.y}`));
  return [...stones.filter((s) => !gone.has(`${s.x},${s.y}`)), { x: e.x, y: e.y, c: e.color }];
}

/** A library ready for practice. Which lines get practiced is chosen by picking start points. */
export type PracticeLibrary = { index: LibraryIndex };

export function preparePractice(library: Library): PracticeLibrary {
  return { index: indexLibrary(library) };
}

/** Start points, for choosing what to practice. */
export function startPoints(p: PracticeLibrary): { id: string; name: string }[] {
  return p.index.library.positions.flatMap((pos) => (pos.start ? [{ id: pos.id, name: pos.name! }] : []));
}

/**
 * The start points to practice from: the saved choice, minus any that no longer exist;
 * when nothing is left (or nothing was saved), every start point.
 */
export function selectedStarts(p: PracticeLibrary, saved: readonly string[] | null): string[] {
  const all = startPoints(p).map((s) => s.id);
  const kept = (saved ?? []).filter((id) => all.includes(id));
  return kept.length > 0 ? kept : all;
}

/** The number of end points: the "joseki in your library" count for scoring. */
export function endPointCount(p: PracticeLibrary): number {
  return p.index.library.positions.filter((pos) => pos.end).length;
}

/** One of the 8 symmetries: optional vertical, horizontal and anti-diagonal flips, applied in that order. */
type Sym = { v: boolean; h: boolean; a: boolean };
const SYMS: Sym[] = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => ({ v: !!(b & 1), h: !!(b & 2), a: !!(b & 4) }));

function toDisplay(s: Sym, x: number, y: number): [number, number] {
  if (s.v) y = MAX - y;
  if (s.h) x = MAX - x;
  if (s.a) [x, y] = [MAX - y, MAX - x];
  return [x, y];
}

function toLibrary(s: Sym, x: number, y: number): [number, number] {
  if (s.a) [x, y] = [MAX - y, MAX - x];
  if (s.h) x = MAX - x;
  if (s.v) y = MAX - y;
  return [x, y];
}

const mapMove = (m: Move, f: (x: number, y: number) => [number, number]): Move => {
  if (m.kind === "pass") return { kind: "pass" };
  const [x, y] = f(m.x, m.y);
  return { kind: "play", x, y };
};

/** The visible corner on small screens: columns 9-18, rows 0-9 (top right). */
const inCorner = (x: number, y: number) => x >= 9 && y <= 9;

/**
 * One practice round on the graph. Methods return the events to show, in order,
 * so the UI can animate them with its own delays.
 */
export class Practice {
  status: PracticeStatus = "playing";
  /** The current position's id (library coordinates), for "open in editor". */
  positionId: string;
  /** Every move from the empty board to here, in library coordinates (the start position's moves, then this round's). */
  readonly movesPlayed: Move[] = [];
  private cur: number;
  private game!: Game;
  private sym: Sym = SYMS[0]!;
  private swap = false;
  private playerMoves = 0;
  private live = new Map<number, boolean>();
  private events: PracticeEvent[] = [];

  /**
   * @param starts ids of the start points the player selected
   * @param smallBoard only play what fits the top-right corner of the display
   */
  constructor(
    private readonly lib: PracticeLibrary,
    private readonly opts: { starts: readonly string[]; smallBoard?: boolean; rng?: () => number },
  ) {
    this.cur = 0;
    this.positionId = lib.index.library.positions[0]!.id;
  }

  private get rng() {
    return this.opts.rng ?? Math.random;
  }

  private choose<T>(items: readonly T[]): T {
    return items[Math.floor(this.rng() * items.length)]!;
  }

  private get positions() {
    return this.lib.index.library.positions;
  }

  /** Moves out of `i` that this round may use: ones that fit the corner if needed, and can still succeed. */
  private usable(i: number) {
    return this.lib.index.children[i]!.filter((e) => this.fits(e.move) && this.isLive(e.to));
  }

  private fits(m: Move): boolean {
    if (!this.opts.smallBoard || m.kind === "pass") return true;
    return inCorner(...toDisplay(this.sym, m.x, m.y));
  }

  /**
   * Whether a round at `i` can still end in success: it is an end point, or it has no moves at all
   * (a dead end, which counts as a success), or a usable move leads to such a position.
   */
  private isLive(i: number): boolean {
    const known = this.live.get(i);
    if (known !== undefined) return known;
    this.live.set(i, false); // the graph has no loops; this only guards against them
    const pos = this.positions[i]!;
    const moves = this.lib.index.children[i]!;
    const result = !!pos.end || moves.length === 0 || moves.some((e) => this.fits(e.move) && this.isLive(e.to));
    this.live.set(i, result);
    return result;
  }

  /** Begin the round. Returns no events (and status "fail") if no selected start point can be practiced. */
  start(): PracticeEvent[] {
    return this.run(() => {
      const selected = new Set(this.opts.starts);
      const options: { start: number; sym: Sym }[] = [];
      this.positions.forEach((pos, i) => {
        if (!pos.start || !selected.has(pos.id)) return;
        if (!this.opts.smallBoard) {
          // On the full board every symmetry fits, so one check covers all 8.
          this.sym = SYMS[0]!;
          if (this.usable(i).length > 0) for (const sym of SYMS) options.push({ start: i, sym });
          return;
        }
        for (const sym of SYMS) {
          this.sym = sym;
          this.live.clear();
          const stones = this.lib.index.games[i]!.stones();
          if (this.opts.smallBoard && !stones.every((s) => inCorner(...toDisplay(sym, s.x, s.y)))) continue;
          if (this.usable(i).length > 0) options.push({ start: i, sym });
        }
      });
      if (options.length === 0) {
        this.status = "fail";
        return;
      }
      // Each start point equally likely, then one of its symmetries.
      const starts = [...new Set(options.map((o) => o.start))];
      const start = this.choose(starts);
      this.sym = this.choose(options.filter((o) => o.start === start)).sym;
      this.live.clear();
      this.moveTo(start);
      this.game = this.lib.index.games[start]!.clone();
      const path = this.pathTo(start);
      this.movesPlayed.push(...path);

      // Half the time the player moves first; otherwise the app does, if it can leave the player a move.
      const appFirst = Math.floor(this.rng() * 2) === 1 && this.usable(start).some((e) => this.usable(e.to).length > 0);
      const playerColor = appFirst ? other(this.game.turn) : this.game.turn;
      this.swap = playerColor === "W";
      const lastMove = path.at(-1);
      const last = lastMove?.kind === "play" && this.game.at(lastMove.x, lastMove.y) ? this.shownPoints([lastMove])[0] : undefined;
      this.events.push({ type: "position", stones: this.game.stones().map((s) => this.shown(s.x, s.y, s.c)), ...(last && { last }) });
      if (appFirst) this.respond(true);
    });
  }

  playerPlay(x: number, y: number): PracticeEvent[] {
    return this.run(() => {
      const [lx, ly] = toLibrary(this.sym, x, y);
      const color = this.game.turn;
      if (!this.game.isValid(lx, ly, color)) return; // an illegal click does nothing
      this.playerMoves++;
      const libraryMove: Move = { kind: "play", x: lx, y: ly };
      const edge = this.usable(this.cur).find((e) => storeMove(e.move) === storeMove(libraryMove));
      const r = this.game.play(lx, ly, color);
      this.movesPlayed.push(libraryMove);
      this.events.push({ type: "stone", color: "B", x, y, captured: r.ok ? this.shownPoints(r.captured) : [] });
      if (!edge) return this.fail(libraryMove);
      this.moveTo(edge.to);
      if (!this.finished()) this.respond(false);
    });
  }

  playerPass(): PracticeEvent[] {
    return this.run(() => {
      this.playerMoves++;
      const libraryMove: Move = { kind: "pass" };
      const edge = this.usable(this.cur).find((e) => e.move.kind === "pass");
      this.movesPlayed.push(libraryMove);
      if (!edge) return this.fail(libraryMove);
      this.game.pass();
      this.events.push({ type: "pass", color: "B" });
      this.moveTo(edge.to);
      if (!this.finished()) this.respond(false);
    });
  }

  /** Whether the player may put a stone on this point (display coordinates), right or wrong. */
  isValid(x: number, y: number): boolean {
    if (this.status !== "playing" || !this.game) return false;
    const [lx, ly] = toLibrary(this.sym, x, y);
    return this.game.isValid(lx, ly, this.game.turn);
  }

  /** Moves that would be correct right now, in display coordinates. */
  expectedMoves(): Move[] {
    return this.usable(this.cur).map((e) => mapMove(e.move, (x, y) => toDisplay(this.sym, x, y)));
  }

  private run(f: () => void): PracticeEvent[] {
    if (this.status !== "playing") return [];
    this.events = [];
    f();
    return this.events;
  }

  /** Moves from the root to position `i`, along its first parents. */
  private pathTo(i: number): Move[] {
    const path: Move[] = [];
    while (i !== 0) {
      const { from, move } = this.lib.index.parents[i]![0]!;
      path.unshift(move);
      i = from;
    }
    return path;
  }

  private moveTo(i: number) {
    this.cur = i;
    this.positionId = this.positions[i]!.id;
  }

  /** The app plays a random usable move (the first one leaves the player something to answer). */
  private respond(first: boolean) {
    let options = this.usable(this.cur);
    if (first) options = options.filter((e) => this.usable(e.to).length > 0);
    const { move, to } = this.choose(options);
    const color = this.game.turn;
    this.movesPlayed.push(move);
    if (move.kind === "pass") {
      this.game.pass();
      this.events.push({ type: "pass", color: "W" });
    } else {
      const r = this.game.play(move.x, move.y, color);
      const [x, y] = toDisplay(this.sym, move.x, move.y);
      this.events.push({ type: "stone", color: "W", x, y, captured: r.ok ? this.shownPoints(r.captured) : [] });
    }
    this.moveTo(to);
    if (!first) this.finished();
  }

  /**
   * After a move: with nothing left to play, the round succeeds; at an end point with moves below,
   * it succeeds half the time and continues the other half.
   */
  private finished(): boolean {
    const left = this.usable(this.cur).length;
    const pos = this.positions[this.cur]!;
    if (left > 0 && !(pos.end && Math.floor(this.rng() * 2) === 0)) return false;
    this.status = "success";
    this.events.push({ type: "success", id: pos.id, ...(pos.name ? { name: pos.name } : {}), playerMoves: this.playerMoves });
    return true;
  }

  private fail(libraryMove: Move) {
    this.status = this.playerMoves === 1 ? "false_start" : "fail";
    this.events.push({
      type: this.status,
      move: mapMove(libraryMove, (x, y) => toDisplay(this.sym, x, y)),
      expected: this.expectedMoves(),
      at: this.positionId,
      libraryMove,
    });
  }

  private shown(x: number, y: number, c: Color): ShownStone {
    const [dx, dy] = toDisplay(this.sym, x, y);
    return { x: dx, y: dy, c: this.swap ? other(c) : c };
  }

  private shownPoints(ps: Point[]): Point[] {
    return ps.map((p) => {
      const [x, y] = toDisplay(this.sym, p.x, p.y);
      return { x, y };
    });
  }
}
