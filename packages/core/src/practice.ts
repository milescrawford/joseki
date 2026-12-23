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

/**
 * The percent (rounded down) of end points succeeded on today, from today's score's `unique` ids.
 * Ids that are not end points of this library (dead ends, deleted joseki) don't count.
 */
export function endPointsCovered(p: PracticeLibrary, unique: Readonly<Record<string, true>>): number {
  const ends = p.index.library.positions.filter((pos) => pos.end);
  if (ends.length === 0) return 0;
  return Math.floor((ends.filter((pos) => unique[pos.id]).length / ends.length) * 100);
}

/**
 * How much practice leans toward a joseki, from how many times it was answered correctly today:
 * its chance of coming up, compared with the others, is multiplied by this.
 */
export function practiceWeight(correctToday: number): number {
  return [1, 0.5, 0.25][correctToday] ?? 0.05;
}

/** Correct answers per joseki (the end point's id, as in "success" events), for one day. */
export type CorrectToday = { date: string; counts: Record<string, number> };

export const emptyCorrectToday = (date: string): CorrectToday => ({ date, counts: {} });

/** Today's counts: nothing if `c` is from another day. */
export function correctCountsFor(c: CorrectToday, today: string): Record<string, number> {
  return c.date === today ? c.counts : {};
}

export function recordCorrect(c: CorrectToday, id: string, today: string): CorrectToday {
  const counts = correctCountsFor(c, today);
  return { date: today, counts: { ...counts, [id]: (counts[id] ?? 0) + 1 } };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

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
export const inCorner = (x: number, y: number) => x >= 9 && y <= 9;

/** Whether every stone lies in the corner shown on small screens (no stones: yes). */
export const fitsCorner = (stones: readonly { x: number; y: number }[]) => stones.every((s) => inCorner(s.x, s.y));

/**
 * One way to read the board: a library position, the symmetry it is shown in, and the moves
 * (library coordinates) that led to it. A board can match several readings at once: the empty
 * board matches all 8, a position that is its own mirror image matches both mirrors. A move is
 * right if it is right in any reading, and only the readings it was right in go on.
 */
type Reading = { sym: Sym; cur: number; moves: Move[] };

/** The moves that would be right now, as shown on the board, each with the readings it leads to. */
type Options = Map<string, { move: Move; next: Reading[] }>;

/**
 * One practice round on the graph. Methods return the events to show, in order,
 * so the UI can animate them with its own delays.
 */
export class Practice {
  status: PracticeStatus = "playing";
  private readings: Reading[] = [{ sym: SYMS[0]!, cur: 0, moves: [] }];
  /** The board, in the library coordinates of `view`: the orientation the round started in. Every reading shows this same board. */
  private game!: Game;
  private view: Sym = SYMS[0]!;
  private swap = false;
  private playerMoves = 0;
  private live = new Map<Sym, Map<number, boolean>>();
  private values = new Map<Sym, Map<number, number>>();
  private events: PracticeEvent[] = [];

  /**
   * @param starts ids of the start points the player selected
   * @param smallBoard only play what fits the top-right corner of the display
   * @param weight how much to lean toward each joseki (by end point id; see `practiceWeight`), default 1
   */
  constructor(
    private readonly lib: PracticeLibrary,
    private readonly opts: { starts: readonly string[]; smallBoard?: boolean; rng?: () => number; weight?: (id: string) => number },
  ) {}

  /** The current position's id (library coordinates), for "open in editor". */
  get positionId(): string {
    return this.positions[this.readings[0]!.cur]!.id;
  }

  /** Every move from the empty board to here, in library coordinates (the start position's moves, then this round's). */
  get movesPlayed(): readonly Move[] {
    return this.readings[0]!.moves;
  }

  private get rng() {
    return this.opts.rng ?? Math.random;
  }

  /** One of `items`, with chances in proportion to `weights` (all equal: like picking uniformly). */
  private choose<T>(items: readonly T[], weights?: readonly number[]): T {
    if (!weights) return items[Math.floor(this.rng() * items.length)]!;
    let r = this.rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < items.length; i++) {
      r -= weights[i]!;
      if (r < 0) return items[i]!;
    }
    return items.at(-1)!;
  }

  /**
   * How much a round from position `i` (orientation `sym`) is worth practicing: the average weight
   * of the joseki it would end on if every choice below were made at random. With every weight 1 it
   * is 1 everywhere. The app picks each choice in proportion to this, so a joseki's chance of coming
   * up is multiplied by its weight, compared with the others.
   */
  private value(sym: Sym, i: number): number {
    if (!this.opts.smallBoard) sym = SYMS[0]!; // on the full board every orientation plays the same
    let values = this.values.get(sym);
    if (!values) this.values.set(sym, (values = new Map()));
    const known = values.get(i);
    if (known !== undefined) return known;
    const pos = this.positions[i]!;
    const w = this.opts.weight?.(pos.id) ?? 1;
    const moves = this.usable(sym, i);
    const below = moves.length === 0 ? w : mean(moves.map((e) => this.value(sym, e.to)));
    // At an end point with moves below, a round stops half the time (see `finished`).
    const v = moves.length > 0 && pos.end ? (w + below) / 2 : below;
    values.set(i, v);
    return v;
  }

  /** The value of the board after a move: the average over the readings it leaves. */
  private valueOf(next: Reading[]): number {
    return mean(next.map((r) => this.value(r.sym, r.cur)));
  }

  private get positions() {
    return this.lib.index.library.positions;
  }

  /** Moves out of `i` that may be used in orientation `sym`: ones that fit the corner if needed, and can still succeed. */
  private usable(sym: Sym, i: number) {
    return this.lib.index.children[i]!.filter((e) => this.fits(sym, e.move) && this.isLive(sym, e.to));
  }

  private fits(sym: Sym, m: Move): boolean {
    if (!this.opts.smallBoard || m.kind === "pass") return true;
    return inCorner(...toDisplay(sym, m.x, m.y));
  }

  /**
   * Whether a round at `i` can still end in success: it is an end point, or it has no moves at all
   * (a dead end, which counts as a success), or a usable move leads to such a position.
   */
  private isLive(sym: Sym, i: number): boolean {
    let live = this.live.get(sym);
    if (!live) this.live.set(sym, (live = new Map()));
    const known = live.get(i);
    if (known !== undefined) return known;
    live.set(i, false); // the graph has no loops; this only guards against them
    const pos = this.positions[i]!;
    const moves = this.lib.index.children[i]!;
    const result = !!pos.end || moves.length === 0 || moves.some((e) => this.fits(sym, e.move) && this.isLive(sym, e.to));
    live.set(i, result);
    return result;
  }

  /** Every reading's usable moves (only those `keep` accepts), grouped by how they look on the board. */
  private options(keep?: (sym: Sym, to: number) => boolean): Options {
    const out: Options = new Map();
    for (const r of this.readings) {
      for (const e of this.usable(r.sym, r.cur)) {
        if (keep && !keep(r.sym, e.to)) continue;
        const move = mapMove(e.move, (x, y) => toDisplay(r.sym, x, y));
        const key = storeMove(move);
        if (!out.has(key)) out.set(key, { move, next: [] });
        out.get(key)!.next.push({ sym: r.sym, cur: e.to, moves: [...r.moves, e.move] });
      }
    }
    return out;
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
          if (this.usable(SYMS[0]!, i).length > 0) for (const sym of SYMS) options.push({ start: i, sym });
          return;
        }
        const stones = this.lib.index.games[i]!.stones();
        for (const sym of SYMS) {
          if (!stones.every((s) => inCorner(...toDisplay(sym, s.x, s.y)))) continue;
          if (this.usable(sym, i).length > 0) options.push({ start: i, sym });
        }
      });
      if (options.length === 0) {
        this.status = "fail";
        return;
      }
      // Each start point equally likely, then one of its symmetries (leaning away from joseki answered today).
      const starts = [...new Set(options.map((o) => o.start))];
      const symsOf = (s: number) => options.filter((o) => o.start === s).map((o) => o.sym);
      const start = this.choose(starts, starts.map((s) => mean(symsOf(s).map((sym) => this.value(sym, s)))));
      const syms = symsOf(start);
      this.view = this.choose(syms, syms.map((sym) => this.value(sym, start)));
      this.game = this.lib.index.games[start]!.clone();
      // Every orientation that shows the same stones is an equally good reading of the board.
      const look = (sym: Sym) =>
        this.game
          .stones()
          .map((s) => `${s.c}${toDisplay(sym, s.x, s.y).join(",")}`)
          .sort()
          .join(" ");
      const shown = look(this.view);
      const path = this.pathTo(start);
      this.readings = [this.view, ...syms.filter((s) => s !== this.view && look(s) === shown)].map((sym) => ({ sym, cur: start, moves: [...path] }));

      // Half the time the player moves first; otherwise the app does, if it can leave the player a move.
      const appFirst = Math.floor(this.rng() * 2) === 1 && this.options((sym, to) => this.usable(sym, to).length > 0).size > 0;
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
      const [gx, gy] = toLibrary(this.view, x, y);
      const color = this.game.turn;
      if (!this.game.isValid(gx, gy, color)) return; // an illegal click does nothing
      this.playerMoves++;
      const move: Move = { kind: "play", x, y };
      const choice = this.options().get(storeMove(move));
      const r = this.game.play(gx, gy, color);
      this.events.push({ type: "stone", color: "B", x, y, captured: r.ok ? this.shownPoints(r.captured) : [] });
      if (!choice) return this.fail(move);
      this.readings = choice.next;
      if (!this.finished()) this.respond(false);
    });
  }

  playerPass(): PracticeEvent[] {
    return this.run(() => {
      this.playerMoves++;
      const move: Move = { kind: "pass" };
      const choice = this.options().get(storeMove(move));
      if (!choice) return this.fail(move);
      this.game.pass();
      this.events.push({ type: "pass", color: "B" });
      this.readings = choice.next;
      if (!this.finished()) this.respond(false);
    });
  }

  /** Whether the player may put a stone on this point (display coordinates), right or wrong. */
  isValid(x: number, y: number): boolean {
    if (this.status !== "playing" || !this.game) return false;
    const [gx, gy] = toLibrary(this.view, x, y);
    return this.game.isValid(gx, gy, this.game.turn);
  }

  /** Moves that would be correct right now, in display coordinates. */
  expectedMoves(): Move[] {
    return [...this.options().values()].map((o) => o.move);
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

  /** The app plays a random usable move (the first one leaves the player something to answer). */
  private respond(first: boolean) {
    const options = this.options(first ? (sym, to) => this.usable(sym, to).length > 0 : undefined);
    const list = [...options.values()];
    const { move, next } = this.choose(list, list.map((o) => this.valueOf(o.next)));
    const color = this.game.turn;
    if (move.kind === "pass") {
      this.game.pass();
      this.events.push({ type: "pass", color: "W" });
    } else {
      const r = this.game.play(...toLibrary(this.view, move.x, move.y), color);
      this.events.push({ type: "stone", color: "W", x: move.x, y: move.y, captured: r.ok ? this.shownPoints(r.captured) : [] });
    }
    this.readings = next;
    if (!first) this.finished();
  }

  /**
   * After a move: with nothing left to play, the round succeeds; at an end point with moves below,
   * it succeeds half the time and continues the other half.
   */
  private finished(): boolean {
    const options = [...this.options().values()];
    const atEnd = this.readings.find((r) => this.positions[r.cur]!.end);
    if (options.length > 0) {
      if (!atEnd) return false;
      // Stop half the time, less if this joseki was answered today and the moves below still need practice.
      const w = this.opts.weight?.(this.positions[atEnd.cur]!.id) ?? 1;
      const below = mean(options.map((o) => this.valueOf(o.next)));
      if (this.rng() * (w + below) >= w) return false;
    }
    // Name the end point if any reading is at one.
    const pos = this.positions[(atEnd ?? this.readings[0]!).cur]!;
    this.status = "success";
    this.events.push({ type: "success", id: pos.id, ...(pos.name ? { name: pos.name } : {}), playerMoves: this.playerMoves });
    return true;
  }

  /** The player's move (display coordinates) is in no reading. */
  private fail(move: Move) {
    const reading = this.readings[0]!;
    const libraryMove = mapMove(move, (x, y) => toLibrary(reading.sym, x, y));
    this.status = this.playerMoves === 1 ? "false_start" : "fail";
    this.events.push({ type: this.status, move, expected: this.expectedMoves(), at: this.positionId, libraryMove });
    reading.moves.push(libraryMove);
  }

  private shown(x: number, y: number, c: Color): ShownStone {
    const [dx, dy] = toDisplay(this.view, x, y);
    return { x: dx, y: dy, c: this.swap ? other(c) : c };
  }

  private shownPoints(ps: Point[]): Point[] {
    return ps.map((p) => {
      const [x, y] = toDisplay(this.view, p.x, p.y);
      return { x, y };
    });
  }
}
