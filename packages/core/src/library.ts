import { z } from "zod";
import { Game } from "./go.js";
import { isAuto, type Move } from "./moves.js";
import type { JosekiData } from "./schema.js";
import { canonicalOrientation, isWholeBoard } from "./symmetry.js";

/*
 * Data format version 4: each user's joseki are one graph of board positions
 * joined by moves (spec: "Joseki graph: editing and storage spec").
 *
 * Stored as a list of positions and a list of moves `[from index, to index, move]`.
 * Position keys (the stones plus the side to move) are not stored; they are
 * recomputed on load by replaying moves from the root (`indexLibrary`).
 */

export const LIBRARY_VERSION = 4 as const;

/** A move as stored: "x,y" or "pass". Its color follows from the side to move. */
export const StoredMoveSchema = z.string().regex(/^(pass|(1[0-8]|[0-9]),(1[0-8]|[0-9]))$/);

export const PositionSchema = z.object({
  /** Stable id, never reused. An end point's id is the joseki's id for stats. */
  id: z.string().min(1),
  /** Practice may begin here, with the moves above it already on the board. */
  start: z.literal(true).optional(),
  /** Reaching this position counts as a success. */
  end: z.literal(true).optional(),
  /** Turns off this position and everything only reachable through it. */
  disabled: z.literal(true).optional(),
  /** Required on start and end points, absent otherwise. */
  name: z.string().min(1).optional(),
  /** Optional notes on any position, shown in the editor. */
  comment: z.string().optional(),
});

export const LibrarySchema = z.object({
  version: z.literal(LIBRARY_VERSION),
  /** The next id to hand out; ids are never reused. */
  nextId: z.number().int().nonnegative(),
  /** positions[0] is the root: the empty board, black to play. */
  positions: z.array(PositionSchema).min(1),
  moves: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative(), StoredMoveSchema])),
});

export type Position = z.infer<typeof PositionSchema>;
export type Library = z.infer<typeof LibrarySchema>;
export type StoredMove = z.infer<typeof StoredMoveSchema>;

export const ROOT_NAME = "Empty board";

export const storeMove = (m: Move): StoredMove => (m.kind === "pass" ? "pass" : `${m.x},${m.y}`);

export function parseStoredMove(s: StoredMove): Move {
  if (s === "pass") return { kind: "pass" };
  const [x, y] = s.split(",").map(Number);
  return { kind: "play", x: x!, y: y! };
}

/** Play a move on a copy of `game`. Returns null if it is illegal. */
function after(game: Game, m: Move): Game | null {
  const g = game.clone();
  if (m.kind === "pass") {
    g.pass();
    return g;
  }
  return g.play(m.x, m.y).ok ? g : null;
}

export type Edge = { move: Move; to: number };

/** A library with its positions' keys and links worked out. */
export type LibraryIndex = {
  library: Library;
  /** Position key (stones plus side to move) of each position, by index. */
  keys: string[];
  /** Index of the position with each key. */
  byKey: Map<string, number>;
  /** Moves out of each position, in stored order. */
  children: Edge[][];
  /** Moves into each position. */
  parents: { from: number; move: Move }[][];
  /** A game at each position (reached along one path), for legality and the board. */
  games: Game[];
};

/**
 * Check a library against the model's rules and work out its positions' keys.
 * Throws if a rule is broken: every position other than the root is reached
 * from the root, keys are unique, every move is legal and lands on the position
 * it names, the graph has no loops, start and end points are named, nothing
 * else is, and a position is never both a start and an end point.
 */
export function indexLibrary(input: Library): LibraryIndex {
  const library = LibrarySchema.parse(input);
  const n = library.positions.length;
  const children: Edge[][] = Array.from({ length: n }, () => []);
  const parents: { from: number; move: Move }[][] = Array.from({ length: n }, () => []);
  for (const [from, to, s] of library.moves) {
    if (from >= n || to >= n) throw new Error(`Move ${from}->${to} names a missing position`);
    if (to === 0) throw new Error("No move may lead to the root");
    const move = parseStoredMove(s);
    if (children[from]!.some((e) => storeMove(e.move) === s)) throw new Error(`Duplicate move ${s} from position ${from}`);
    children[from]!.push({ move, to });
    parents[to]!.push({ from, move });
  }

  const ids = new Set<string>();
  library.positions.forEach((p, i) => {
    if (ids.has(p.id)) throw new Error(`Duplicate position id ${p.id}`);
    ids.add(p.id);
    if (p.start && p.end) throw new Error(`Position ${p.id} is both a start and an end point`);
    if (Boolean(p.start || p.end) !== (p.name !== undefined)) throw new Error(`Position ${p.id}: only start and end points have names`);
    if (i > 0 && parents[i]!.length === 0) throw new Error(`Position ${p.id} has no moves leading to it`);
  });
  const root = library.positions[0]!;
  if (!root.start) throw new Error("The root must be a start point");

  // Replay in topological order (Kahn), which also proves there are no loops.
  const games: (Game | undefined)[] = new Array(n);
  const keys: string[] = new Array(n);
  const byKey = new Map<string, number>();
  games[0] = new Game();
  const waiting = parents.map((p) => p.length);
  const queue = [0];
  let seen = 0;
  while (queue.length > 0) {
    const i = queue.shift()!;
    seen++;
    const key = games[i]!.key();
    if (byKey.has(key)) throw new Error(`Positions ${library.positions[byKey.get(key)!]!.id} and ${library.positions[i]!.id} are the same position`);
    keys[i] = key;
    byKey.set(key, i);
    for (const { move, to } of children[i]!) {
      const g = after(games[i]!, move);
      if (!g) throw new Error(`Illegal move ${storeMove(move)} from position ${library.positions[i]!.id}`);
      if (games[to] === undefined) games[to] = g;
      else if (games[to]!.key() !== g.key()) throw new Error(`Moves into position ${library.positions[to]!.id} disagree about it`);
      if (--waiting[to]! === 0) queue.push(to);
    }
  }
  if (seen !== n) throw new Error("The library has a loop");
  return { library, keys, byKey, children, parents, games: games as Game[] };
}

/** An empty library: just the root. */
export function emptyLibrary(): Library {
  return { version: LIBRARY_VERSION, nextId: 1, positions: [{ id: "0", start: true, name: ROOT_NAME }], moves: [] };
}

/** What the version 3 to 4 conversion did, for review before cutover. */
export type ConversionReport = {
  josekis: number;
  positions: number;
  endPoints: number;
  startPoints: number;
  /** Joseki whose last position was already another joseki's end point (names joined). */
  mergedDuplicates: number;
  /** Whole-board lines left in their original orientation. */
  wholeBoard: number;
  /** Disabled joseki (or joseki in disabled groups) that are a prefix of an enabled one, so stay enabled. */
  disabledPrefixes: string[];
  /** Groups whose name became a start point's name. */
  groupNamesKept: string[];
  /** Groups whose shared first position is an end point, so it stays an end point. */
  groupNamesOnEndPoints: string[];
  /** Groups whose joseki don't share a first move; the name is dropped. */
  groupNamesDropped: string[];
  /** Groups whose shared position is another group's too (or a setup start point); the name is dropped. */
  groupNamesClashing: string[];
  /** Setup stones after the start of a line, now normal moves. */
  midLineSetupStones: number;
  /** Positions reached by leading setup stones that are also an end point, so are not start points. */
  setupStartsOnEndPoints: string[];
  /** Joseki with no moves (dropped). */
  emptyJosekis: string[];
  /** Joseki cut short at a move that was illegal or repeated an earlier position. */
  truncated: { joseki: string; at: number; reason: "illegal" | "repeats" }[];
};

type Line = { group: JosekiData["groups"][number]; label: string; enabled: boolean; path: number[]; setupStart?: number };

/**
 * Convert version 3 data (groups of joseki, each a list of moves) into one graph.
 *
 * 1. Each line is rotated so its first stone is in the top-right corner (whole-board lines excepted),
 *    then replayed from the empty board. Leading setup stones lead to its start point.
 * 2. Lines merge by position, so shared openings and transpositions become one node.
 * 3. The last position of each joseki is an end point named after its comment; joseki that end on
 *    the same position have their names joined.
 * 4. A disabled joseki (or one in a disabled group) disables the first position on its path that no
 *    enabled joseki uses; if there is none it stays enabled and is reported.
 * 5. A group's name goes on the deepest position all of its joseki share (a one-joseki group: its
 *    first position), as a start point. It is dropped, and reported, when the group's joseki share no
 *    first move, when another group lands on the same position, or when that position is an end point.
 * 6. Setup stones after the start of a line become normal moves, and are counted.
 */
export function convertToLibrary(data: JosekiData): { library: Library; report: ConversionReport } {
  const report: ConversionReport = {
    josekis: 0, positions: 0, endPoints: 0, startPoints: 0, mergedDuplicates: 0, wholeBoard: 0,
    disabledPrefixes: [], groupNamesKept: [], groupNamesOnEndPoints: [], groupNamesDropped: [], groupNamesClashing: [],
    midLineSetupStones: 0, setupStartsOnEndPoints: [], emptyJosekis: [], truncated: [],
  };

  const games: Game[] = [new Game()];
  const byKey = new Map<string, number>([[games[0]!.key(), 0]]);
  const children: Map<StoredMove, number>[] = [new Map()];
  const moves: [number, number, StoredMove][] = [];

  /** Whether `target` can be reached from `from` (adding from->target's parent would then loop). */
  const reaches = (from: number, target: number): boolean => {
    const stack = [from];
    const seen = new Set<number>();
    while (stack.length) {
      const i = stack.pop()!;
      if (i === target) return true;
      if (seen.has(i)) continue;
      seen.add(i);
      for (const to of children[i]!.values()) stack.push(to);
    }
    return false;
  };

  const lines: Line[] = [];
  const endNames = new Map<number, string[]>();

  for (const group of data.groups) {
    for (const joseki of group.josekis) {
      report.josekis++;
      const label = `${group.name} / ${joseki.comment || `#${joseki.id}`}`;
      if (joseki.moves.length === 0) {
        report.emptyJosekis.push(label);
        continue;
      }
      if (isWholeBoard(joseki.moves)) report.wholeBoard++;
      const line = canonicalOrientation(joseki.moves);
      const leading = line.findIndex((m) => !isAuto(m));
      const setupCount = leading === -1 ? line.length : leading;
      report.midLineSetupStones += line.slice(setupCount).filter(isAuto).length;

      const path = [0];
      let cur = 0;
      for (let i = 0; i < line.length; i++) {
        const m = line[i]!;
        const s = storeMove(m);
        let next = children[cur]!.get(s);
        if (next === undefined) {
          const g = after(games[cur]!, m);
          if (!g) {
            report.truncated.push({ joseki: label, at: i, reason: "illegal" });
            break;
          }
          const key = g.key();
          next = byKey.get(key);
          if (next !== undefined && (path.includes(next) || reaches(next, cur))) {
            report.truncated.push({ joseki: label, at: i, reason: "repeats" });
            break;
          }
          if (next === undefined) {
            next = games.length;
            games.push(g);
            children.push(new Map());
            byKey.set(key, next);
          }
          children[cur]!.set(s, next);
          moves.push([cur, next, s]);
        }
        cur = next;
        path.push(cur);
      }
      if (cur === 0) {
        report.emptyJosekis.push(label);
        continue;
      }
      const ln: Line = { group, label, enabled: group.enabled && joseki.enabled, path };
      if (setupCount > 0 && path.length > setupCount) ln.setupStart = path[setupCount];
      lines.push(ln);
      const names = endNames.get(cur) ?? [];
      if (names.length > 0) report.mergedDuplicates++;
      names.push(joseki.comment.trim() || `#${joseki.id}`);
      endNames.set(cur, names);
    }
  }

  const n = games.length;
  const positions: Position[] = Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  positions[0] = { id: "0", start: true, name: ROOT_NAME };
  const unique = (xs: string[]) => [...new Set(xs)];

  // 3. End points.
  for (const [i, names] of endNames) {
    positions[i]!.end = true;
    positions[i]!.name = unique(names).join(" / ");
  }

  // Start points: leading setup stones, then group names.
  const startNames = new Map<number, string[]>();
  const addStart = (i: number, name: string) => startNames.set(i, [...(startNames.get(i) ?? []), name]);
  for (const ln of lines) {
    if (ln.setupStart === undefined) continue;
    if (positions[ln.setupStart]!.end) report.setupStartsOnEndPoints.push(ln.label);
    else addStart(ln.setupStart, ln.group.name);
  }

  // 5. Group names go on the deepest position all of a group's joseki share (a one-joseki group: its first
  //    position). Other groups may pass through it; two groups landing on the same position, or on a setup
  //    start point, drop their names.
  const candidates = new Map<JosekiData["groups"][number], number>();
  for (const group of data.groups) {
    const own = lines.filter((l) => l.group === group);
    if (own.length === 0) continue;
    if (own.some((l) => l.setupStart !== undefined)) continue; // named by its setup start points above
    let depth = 1;
    if (own.length > 1) {
      depth = 0;
      while (own.every((l) => l.path.length > depth + 1 && l.path[depth + 1] === own[0]!.path[depth + 1])) depth++;
    }
    if (depth === 0) report.groupNamesDropped.push(group.name);
    else candidates.set(group, own[0]!.path[depth]!);
  }
  const claims = new Map<number, number>();
  for (const i of candidates.values()) claims.set(i, (claims.get(i) ?? 0) + 1);
  for (const [group, i] of candidates) {
    if (claims.get(i)! > 1 || startNames.has(i)) report.groupNamesClashing.push(group.name);
    else if (positions[i]!.end) report.groupNamesOnEndPoints.push(group.name);
    else {
      addStart(i, group.name);
      report.groupNamesKept.push(group.name);
    }
  }

  // Several start points may get the same name (a group with several setups): number the later ones.
  const taken = new Map<string, number>([[ROOT_NAME, 1]]);
  for (const [i, names] of [...startNames].sort(([a], [b]) => a - b)) {
    const base = unique(names).join(" / ");
    const count = (taken.get(base) ?? 0) + 1;
    taken.set(base, count);
    Object.assign(positions[i]!, { start: true, name: count === 1 ? base : `${base} (${count})` });
  }

  // 4. Disabled joseki and groups.
  const usedByEnabled = new Set(lines.filter((l) => l.enabled).flatMap((l) => l.path));
  for (const ln of lines) {
    if (ln.enabled) continue;
    const first = ln.path.slice(1).find((i) => !usedByEnabled.has(i));
    if (first === undefined) report.disabledPrefixes.push(ln.label);
    else positions[first]!.disabled = true;
  }

  const library: Library = { version: LIBRARY_VERSION, nextId: n, positions, moves };
  report.positions = n;
  report.endPoints = positions.filter((p) => p.end).length;
  report.startPoints = positions.filter((p) => p.start).length;
  indexLibrary(library); // the result must obey every rule of the model
  return { library, report };
}
