import { describe, expect, it } from "vitest";
import {
  allSymmetries, convertToLibrary, correctCountsFor, fitsCorner, emptyCorrectToday, endPointCount, endPointsCovered, practiceWeight, recordCorrect, Practice, play, preparePractice, selectedStarts, starterData, startPoints, storeMove,
  type PracticeEvent, type JosekiDataV3, type Library, type Move,
} from "../src/index.js";

/** Seeded random numbers so failures are reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const p = (...xy: number[]): Move[] => xy.reduce<Move[]>((out, v, i) => (i % 2 ? [...out, play(xy[i - 1]!, v)] : out), []);

/** A library from lines (already in top-right orientation), one group each so no group names are added. */
function library(...lines: { name: string; moves: Move[]; enabled?: boolean }[]): Library {
  const data: JosekiDataV3 = {
    version: 3,
    settings: { allowUnrestrictedAutoStones: false },
    groups: [{ id: 1, name: "All", enabled: true, josekis: lines.map((l, i) => ({ id: i + 1, comment: l.name, enabled: l.enabled ?? true, moves: l.moves })) }],
  };
  const lib = convertToLibrary(data).library;
  // Keep only the root as a start point, so tests choose their own.
  lib.positions.forEach((x, i) => { if (i > 0 && x.start) { delete x.start; if (!x.end) delete x.name; } });
  return lib;
}

/** The index of the position reached by `moves` from the root. */
function at(lib: Library, moves: Move[]): number {
  let cur = 0;
  for (const m of moves) cur = lib.moves.find(([f, , s]) => f === cur && s === storeMove(m))![1];
  return cur;
}

/** Play a round where the player always picks a correct move. */
function perfectRound(lib: Library, seed: number, opts: { starts?: string[]; smallBoard?: boolean } = {}) {
  const rng = mulberry32(seed);
  const pr = new Practice(preparePractice(lib), { starts: opts.starts ?? ["0"], smallBoard: opts.smallBoard, rng });
  const events: PracticeEvent[] = [...pr.start()];
  let guard = 0;
  while (pr.status === "playing" && guard++ < 200) {
    const options = pr.expectedMoves();
    expect(options.length, `seed ${seed}: stuck with no move`).toBeGreaterThan(0);
    const m = options[Math.floor(rng() * options.length)]!;
    events.push(...(m.kind === "pass" ? pr.playerPass() : pr.playerPlay(m.x, m.y)));
  }
  return { pr, events };
}

describe("Practice", () => {
  it("the converted starter set can always be completed, on both board sizes", () => {
    const lib = starterData();
    const starts = startPoints(preparePractice(lib)).map((s) => s.id);
    for (let seed = 1; seed <= 300; seed++) expect(perfectRound(lib, seed, { starts }).pr.status).toBe("success");
    for (let seed = 1; seed <= 100; seed++) {
      const { pr, events } = perfectRound(lib, seed, { starts, smallBoard: true });
      expect(pr.status).toBe("success");
      for (const e of events) {
        if (e.type === "stone") expect(e.x >= 9 && e.y <= 9, `seed ${seed}`).toBe(true);
        if (e.type === "position") for (const s of e.stones) expect(s.x >= 9 && s.y <= 9).toBe(true);
      }
    }
  });

  it("uses every symmetry", () => {
    const lib = library({ name: "approach", moves: p(15, 2, 13, 2) });
    const firsts = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const { events } = perfectRound(lib, seed);
      const first = events.find((e) => e.type === "stone")!;
      if (first.type === "stone") firsts.add(`${first.x},${first.y}`);
    }
    expect(firsts.size).toBe(8); // a 3-4 point has 8 images
  });

  it("accepts a move in any orientation the board allows, and answers in that orientation", () => {
    const line = p(15, 2, 13, 2, 13, 3);
    const lib = library({ name: "approach", moves: line });
    const images = new Set(allSymmetries(line).map((s) => s.map(storeMove).join(" ")));
    const firsts = new Set<string>();
    let played = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const pr = new Practice(preparePractice(lib), { starts: ["0"], rng: mulberry32(seed) });
      const start = pr.start();
      if (start.some((e) => e.type === "stone")) continue; // the app moved first
      // The empty board looks the same in every orientation, so all 8 images of the first move are right.
      const expected = pr.expectedMoves();
      expect(expected).toHaveLength(8);
      const first = expected[played++ % 8]! as Move & { kind: "play" };
      firsts.add(storeMove(first));
      const reply = pr.playerPlay(first.x, first.y).find((e) => e.type === "stone" && e.color === "W");
      expect(reply?.type).toBe("stone");
      if (reply?.type !== "stone") continue;
      // The answer continues the same image of the line, and from then on only that image is right.
      const next = pr.expectedMoves();
      expect(next).toHaveLength(1);
      expect(images.has([first, play(reply.x, reply.y), next[0]!].map(storeMove).join(" ")), `seed ${seed}`).toBe(true);
    }
    expect(firsts.size).toBe(8);
  });

  it("accepts the mirror image of the expected move on a position that is its own mirror image", () => {
    // Black 3-3 and white 4-4 sit on the corner's diagonal, so 15,2 and its mirror 16,3 are the same move.
    const lib = library({ name: "hane", moves: p(16, 2, 15, 3, 15, 2) });
    const start = at(lib, p(16, 2, 15, 3));
    Object.assign(lib.positions[start]!, { start: true, name: "Diagonal" });
    for (let seed = 1; seed <= 20; seed++) {
      for (const pick of [0, 1]) {
        const pr = new Practice(preparePractice(lib), { starts: [lib.positions[start]!.id], rng: mulberry32(seed) });
        pr.start();
        const expected = pr.expectedMoves();
        expect(expected).toHaveLength(2);
        const m = expected[pick]! as Move & { kind: "play" };
        pr.playerPlay(m.x, m.y);
        expect(pr.status, `seed ${seed}, move ${pick}`).toBe("success");
      }
    }
  });

  it("on the small board, accepts both orientations that fit the corner", () => {
    const lib = library({ name: "approach", moves: p(15, 2, 13, 2, 13, 3) });
    for (let seed = 1; seed <= 20; seed++) {
      const pr = new Practice(preparePractice(lib), { starts: ["0"], smallBoard: true, rng: mulberry32(seed) });
      if (pr.start().some((e) => e.type === "stone")) continue;
      const expected = pr.expectedMoves().map(storeMove).sort();
      expect(expected).toEqual([play(15, 2), play(16, 3)].map(storeMove).sort());
    }
  });

  it("always shows the player as black, swapping colors when the player takes white", () => {
    const lib = library({ name: "approach", moves: p(15, 2, 13, 2, 13, 3) });
    let appFirst = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const { events } = perfectRound(lib, seed);
      const stones = events.filter((e) => e.type === "stone");
      if (stones[0]!.type === "stone" && stones[0]!.color === "W") appFirst++;
      // The player's moves alternate with the app's; whoever starts, colors alternate B/W from the player's view.
      for (let i = 1; i < stones.length; i++) expect((stones[i] as { color: string }).color).not.toBe((stones[i - 1] as { color: string }).color);
    }
    expect(appFirst).toBeGreaterThan(20);
    expect(appFirst).toBeLessThan(80);
  });

  it("shows a start point's position and starts there", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) }, { name: "b", moves: p(15, 3, 13, 2) });
    const start = at(lib, p(15, 2, 13, 2));
    Object.assign(lib.positions[start]!, { start: true, name: "Approach" });
    for (let seed = 1; seed <= 20; seed++) {
      const { events, pr } = perfectRound(lib, seed, { starts: [lib.positions[start]!.id] });
      const pos = events[0]!;
      expect(pos.type).toBe("position");
      if (pos.type === "position") {
        expect(pos.stones).toHaveLength(2);
        // The last move into the start point (white's 13,2) is marked, in the round's orientation:
        // it is one of the two stones, and the other one (black's 15,2) has the other color.
        const marked = pos.stones.find((s) => s.x === pos.last?.x && s.y === pos.last?.y);
        const other = pos.stones.find((s) => s !== marked);
        expect(marked).toBeDefined();
        expect(marked!.c).not.toBe(other!.c);
      }
      expect(pr.positionId).toBe(lib.positions[at(lib, p(15, 2, 13, 2, 13, 3))]!.id);
    }
  });

  it("marks no last move when starting from the empty board", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) });
    for (let seed = 1; seed <= 10; seed++) {
      const pos = perfectRound(lib, seed).events[0]!;
      expect(pos.type === "position" && pos.last).toBeUndefined();
    }
  });

  it("fails a move that isn't in the library, and calls a wrong first move a false start", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) });
    const run = (seed: number, wrongAt: number) => {
      const pr = new Practice(preparePractice(lib), { starts: ["0"], rng: mulberry32(seed) });
      pr.start();
      for (let i = 0; i < wrongAt; i++) {
        const m = pr.expectedMoves()[0]!;
        if (m.kind === "play") pr.playerPlay(m.x, m.y);
      }
      const expected = pr.expectedMoves();
      const free = [[9, 9], [0, 0], [18, 18]].find(([x, y]) => !expected.some((m) => m.kind === "play" && m.x === x && m.y === y))!;
      return { pr, events: pr.playerPlay(free[0]!, free[1]!) };
    };
    for (let seed = 1; seed <= 10; seed++) {
      const first = run(seed, 0);
      expect(first.pr.status).toBe("false_start");
      const fail = first.events.at(-1)!;
      expect(fail.type).toBe("false_start");
      if (fail.type === "false_start") expect(fail.expected.length).toBeGreaterThan(0);
    }
    const later = [...Array(20).keys()].map((s) => run(s + 1, 1)).find((r) => r.pr.status === "fail");
    expect(later, "a second move can fail").toBeDefined();
  });

  it("halves a joseki's chance after one correct answer today, quarters it after two, and keeps 5% after three", () => {
    expect([0, 1, 2, 3, 4, 10].map(practiceWeight)).toEqual([1, 0.5, 0.25, 0.05, 0.05, 0.05]);
  });

  it("counts correct answers per joseki for today only", () => {
    let c = recordCorrect(emptyCorrectToday("2026-12-22"), "7", "2026-12-22");
    c = recordCorrect(c, "7", "2026-12-22");
    c = recordCorrect(c, "9", "2026-12-22");
    expect(correctCountsFor(c, "2026-12-22")).toEqual({ "7": 2, "9": 1 });
    // A new day starts from nothing.
    expect(correctCountsFor(c, "2026-12-23")).toEqual({});
    expect(recordCorrect(c, "9", "2026-12-23")).toEqual({ date: "2026-12-23", counts: { "9": 1 } });
  });

  it("steers away from joseki answered correctly today, in proportion to their weight", () => {
    // One first move, two possible replies from the app: two joseki.
    const lib = library({ name: "a", moves: p(15, 2, 13, 2) }, { name: "b", moves: p(15, 2, 16, 4) });
    const a = lib.positions[at(lib, p(15, 2, 13, 2))]!.id;
    // Only rounds where the player moves first, so the app picks the reply.
    const share = (weight?: (id: string) => number) => {
      let hits = 0;
      let rounds = 0;
      for (let seed = 1; seed <= 2000; seed++) {
        const pr = new Practice(preparePractice(lib), { starts: ["0"], rng: mulberry32(seed), weight });
        const events = [...pr.start()];
        if (events.some((e) => e.type === "stone")) continue;
        rounds++;
        while (pr.status === "playing") {
          const m = pr.expectedMoves()[0]!;
          events.push(...(m.kind === "pass" ? pr.playerPass() : pr.playerPlay(m.x, m.y)));
        }
        if (events.some((e) => e.type === "success" && e.id === a)) hits++;
      }
      return hits / rounds;
    };
    expect(share()).toBeCloseTo(0.5, 1);
    // Weights 0.5 vs 1: a third of the rounds; 0.05 vs 1: about 5%.
    expect(share((id) => (id === a ? 0.5 : 1))).toBeCloseTo(1 / 3, 1);
    expect(share((id) => (id === a ? 0.05 : 1))).toBeLessThan(0.08);
    // Equal weights, however small, change nothing.
    expect(share(() => 0.05)).toBeCloseTo(0.5, 1);
  });

  it("is just as likely to stop at an end point with moves below, unless that joseki was answered today", () => {
    // "short" ends after one reply; "long" goes on from there.
    const lib = library({ name: "short", moves: p(15, 2, 13, 2) }, { name: "long", moves: p(15, 2, 13, 2, 13, 3, 12, 3) });
    const short = lib.positions[at(lib, p(15, 2, 13, 2))]!.id;
    const stops = (weight?: (id: string) => number) => {
      let n = 0;
      let rounds = 0;
      for (let seed = 1; seed <= 2000; seed++) {
        const pr = new Practice(preparePractice(lib), { starts: ["0"], rng: mulberry32(seed), weight });
        const events = [...pr.start()];
        if (events.some((e) => e.type === "stone")) continue; // the app moved first
        rounds++;
        while (pr.status === "playing") {
          const m = pr.expectedMoves()[0]!;
          events.push(...(m.kind === "pass" ? pr.playerPass() : pr.playerPlay(m.x, m.y)));
        }
        if (events.some((e) => e.type === "success" && e.id === short)) n++;
      }
      return n / rounds;
    };
    const base = stops();
    expect(stops((id) => (id === short ? 0.05 : 1))).toBeLessThan(base / 4);
  });

  it("reports the share of end points succeeded on today, rounded down", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2) }, { name: "b", moves: p(15, 2, 16, 4) }, { name: "c", moves: p(15, 3, 13, 2) });
    const pl = preparePractice(lib);
    const id = (moves: Move[]) => lib.positions[at(lib, moves)]!.id;
    expect(endPointsCovered(pl, {})).toBe(0);
    expect(endPointsCovered(pl, { [id(p(15, 2, 13, 2))]: true })).toBe(33);
    expect(endPointsCovered(pl, { [id(p(15, 2, 13, 2))]: true, [id(p(15, 2, 16, 4))]: true })).toBe(66);
    // Ids that are not end points (a dead end, or a joseki since deleted) don't count.
    expect(endPointsCovered(pl, { [id(p(15, 2))]: true, gone: true })).toBe(0);
    expect(endPointsCovered(pl, Object.fromEntries(["a", "b", "c"].map((_, i) => [id([p(15, 2, 13, 2), p(15, 2, 16, 4), p(15, 3, 13, 2)][i]!), true])))).toBe(100);
    expect(endPointsCovered(preparePractice(library()), {})).toBe(0);
  });

  it("counts every end point as a joseki in the library", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) }, { name: "b", moves: p(15, 2, 13, 2, 16, 4) }, { name: "was off", enabled: false, moves: p(15, 3) });
    expect(endPointCount(preparePractice(lib))).toBe(3);
  });

  it("at an end point with moves below, sometimes stops and sometimes goes on", () => {
    const lib = library({ name: "short", moves: p(15, 2, 13, 2) }, { name: "long", moves: p(15, 2, 13, 2, 13, 3, 12, 3) });
    const names = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const last = perfectRound(lib, seed).events.at(-1)!;
      if (last.type === "success") names.add(last.name!);
    }
    expect(names).toEqual(new Set(["short", "long"]));
  });

  it("counts a dead end that isn't an end point as a success", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) });
    const end = at(lib, p(15, 2, 13, 2, 13, 3));
    delete lib.positions[end]!.end;
    delete lib.positions[end]!.name;
    const last = perfectRound(lib, 1).events.at(-1)!;
    expect(last).toMatchObject({ type: "success", id: lib.positions[end]!.id });
    expect((last as { name?: string }).name).toBeUndefined();
  });

  it("on a small board, skips lines that leave the corner", () => {
    const lib = library({ name: "corner", moves: p(15, 2, 13, 2) }, { name: "wide", moves: p(15, 2, 5, 3) });
    for (let seed = 1; seed <= 50; seed++) {
      const last = perfectRound(lib, seed, { smallBoard: true }).events.at(-1)!;
      expect(last.type === "success" && last.name).toBe("corner");
    }
  });

  it("records the moves from the empty board, for opening the editor", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) });
    const start = at(lib, p(15, 2));
    Object.assign(lib.positions[start]!, { start: true, name: "3-4" });
    const { pr } = perfectRound(lib, 3, { starts: [lib.positions[start]!.id] });
    expect(pr.movesPlayed).toEqual(p(15, 2, 13, 2, 13, 3));
  });

  it("keeps the saved choice of start points, falling back to all of them", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2, 13, 3) }, { name: "b", moves: p(15, 3, 13, 2, 12, 2) });
    const s1 = at(lib, p(15, 2));
    const s2 = at(lib, p(15, 3, 13, 2));
    Object.assign(lib.positions[s1]!, { start: true, name: "3-4" });
    Object.assign(lib.positions[s2]!, { start: true, name: "4-4 approach" });
    const prepared = preparePractice(lib);
    const [id1, id2] = [lib.positions[s1]!.id, lib.positions[s2]!.id];
    expect(selectedStarts(prepared, null).sort()).toEqual(["0", id1, id2].sort());
    expect(selectedStarts(prepared, [id1, "gone"])).toEqual([id1]);
    expect(selectedStarts(prepared, ["gone"])).toHaveLength(3);
  });

  it("reports nothing to practice when no selected start point can be played", () => {
    const lib = library({ name: "a", moves: p(15, 2, 13, 2) });
    const pr = new Practice(preparePractice(lib), { starts: ["no such id"] });
    expect(pr.start()).toEqual([]);
    expect(pr.status).toBe("fail");
  });
});

describe("fitsCorner", () => {
  it("accepts stones in columns 9-18, rows 0-9", () => {
    expect(fitsCorner([{ x: 15, y: 3 }, { x: 9, y: 9 }, { x: 18, y: 0 }])).toBe(true);
    expect(fitsCorner([])).toBe(true);
  });

  it("rejects a stone left of column 9 or below row 9", () => {
    expect(fitsCorner([{ x: 15, y: 3 }, { x: 8, y: 3 }])).toBe(false);
    expect(fitsCorner([{ x: 15, y: 3 }, { x: 15, y: 10 }])).toBe(false);
  });
});
