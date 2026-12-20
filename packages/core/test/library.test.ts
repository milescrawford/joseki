import { describe, expect, it } from "vitest";
import fixtures from "./legacy-fixtures.json";
import {
  canonicalOrientation, convertToLibrary, emptyLibrary, indexLibrary, isWholeBoard, pass, play, starterData,
  storeMove, upgradeJosekiData, type JosekiData, type Library, type Move,
} from "../src/index.js";

const v3 = (groups: { name: string; enabled?: boolean; josekis: { comment: string; enabled?: boolean; moves: Move[] }[] }[]): JosekiData => ({
  version: 3,
  settings: { allowUnrestrictedAutoStones: true },
  groups: groups.map((g, gi) => ({
    id: gi + 1, name: g.name, enabled: g.enabled ?? true,
    josekis: g.josekis.map((j, ji) => ({ id: gi * 100 + ji + 1, comment: j.comment, enabled: j.enabled ?? true, moves: j.moves })),
  })),
});
const p = (...xy: number[]): Move[] => xy.reduce<Move[]>((out, v, i) => (i % 2 ? [...out, play(xy[i - 1]!, v)] : out), []);

/** Follow `moves` from position `from`; returns the positions visited, or null if a move is missing. */
function walk(lib: Library, from: number, moves: Move[]): number[] | null {
  const path = [from];
  let cur = from;
  for (const m of moves) {
    const edge = lib.moves.find(([f, , s]) => f === cur && s === storeMove(m));
    if (!edge) return null;
    cur = edge[1];
    path.push(cur);
  }
  return path;
}

describe("canonical orientation", () => {
  it("puts the first stone in the top-right corner, whichever corner it was entered in", () => {
    for (const first of [[3, 3], [15, 3], [3, 15], [15, 15], [2, 16], [16, 2]]) {
      const m = canonicalOrientation(p(first[0]!, first[1]!))[0]!;
      expect(m.kind === "play" && m.x >= 9 && m.y <= 9, JSON.stringify(first)).toBe(true);
    }
  });

  it("gives mirrored lines the same orientation, so they merge", () => {
    const a = p(15, 3, 13, 2, 16, 5); // 4-4, approach from the left, ...
    const b = p(15, 3, 16, 5, 13, 2); // ... its mirror image across the corner's diagonal
    const mirrorB = b.map((m) => (m.kind === "play" ? play(18 - m.y, 18 - m.x) : m));
    expect(canonicalOrientation(a)).toEqual(canonicalOrientation(p(3, 15, 5, 16, 2, 13)));
    expect(canonicalOrientation(b)).toEqual(canonicalOrientation(mirrorB));
  });

  it("keeps setup flags and passes", () => {
    const line: Move[] = [play(3, 3, true), pass(true), play(2, 5)];
    const c = canonicalOrientation(line);
    expect(c.map((m) => [m.kind, m.auto === true])).toEqual([["play", true], ["pass", true], ["play", false]]);
  });

  it("leaves whole-board lines alone", () => {
    const fuseki = p(15, 3, 3, 15, 15, 15);
    expect(isWholeBoard(fuseki)).toBe(true);
    expect(canonicalOrientation(fuseki)).toEqual(fuseki);
    expect(isWholeBoard(p(15, 3, 9, 9, 12, 2))).toBe(false); // the center line still counts as the corner's
  });
});

describe("convertToLibrary", () => {
  it("merges shared openings and lines from different corners into one branch", () => {
    const { library, report } = convertToLibrary(v3([{ name: "A", josekis: [
      { comment: "one", moves: p(15, 3, 13, 2, 16, 5) },
      { comment: "two", moves: p(3, 15, 5, 16, 2, 13, 2, 14) }, // the same opening in another corner, then one more move
    ] }]));
    // root + 3 shared positions + 1 more
    expect(report.positions).toBe(5);
    expect(report.endPoints).toBe(2);
    expect(library.positions.filter((x) => x.end).map((x) => x.name)).toEqual(["one", "two"]);
  });

  it("joins transpositions into one position and joins the names of joseki that end there", () => {
    const { library, report } = convertToLibrary(v3([{ name: "A", josekis: [
      { comment: "first order", moves: p(15, 3, 13, 2, 16, 5, 12, 3) },
      { comment: "second order", moves: p(15, 3, 12, 3, 16, 5, 13, 2) },
    ] }]));
    expect(report.mergedDuplicates).toBe(1);
    const ends = library.positions.filter((x) => x.end);
    expect(ends).toHaveLength(1);
    expect(ends[0]!.name).toBe("first order / second order");
    const index = indexLibrary(library);
    const end = library.positions.indexOf(ends[0]!);
    expect(index.parents[end]).toHaveLength(2);
  });

  it("turns leading setup stones into a start point named after the group", () => {
    const setup: Move[] = [play(15, 3, true), pass(true), play(16, 2, true), pass(true)];
    const { library, report } = convertToLibrary(v3([
      { name: "Normal", josekis: [{ comment: "plain", moves: p(15, 3, 13, 2) }] },
      { name: "Setups", josekis: [
        { comment: "a", moves: [...setup, play(13, 2), play(14, 2)] },
        { comment: "b", moves: [...setup, play(12, 2)] },
      ] },
    ]));
    const starts = library.positions.filter((x) => x.start);
    expect(starts.map((x) => x.name)).toEqual(["Empty board", "Normal", "Setups"]); // a one-joseki group names its first move
    const start = library.positions.indexOf(starts[2]!);
    expect(walk(library, 0, setup.map((m) => ({ ...m, auto: undefined })) as Move[])!.at(-1)).toBe(start);
    expect(walk(library, start, [play(13, 2), play(14, 2)])).not.toBeNull();
    expect(report.midLineSetupStones).toBe(0);
  });

  it("numbers start points that would share a name", () => {
    const { library } = convertToLibrary(v3([{ name: "Setups", josekis: [
      { comment: "a", moves: [play(15, 3, true), play(13, 2)] },
      { comment: "b", moves: [play(16, 3, true), play(13, 2)] },
    ] }]));
    expect(library.positions.filter((x) => x.start).map((x) => x.name)).toEqual(["Empty board", "Setups", "Setups (2)"]);
  });

  it("counts setup stones in the middle of a line and makes them normal moves", () => {
    const { library, report } = convertToLibrary(v3([{ name: "A", josekis: [
      { comment: "mid", moves: [play(15, 3), play(13, 2), play(16, 5, true), play(12, 3)] },
    ] }]));
    expect(report.midLineSetupStones).toBe(1);
    expect(library.positions.filter((x) => x.start)).toHaveLength(2); // root and the group's first move
  });

  it("names the deepest position a group's joseki share as a start point", () => {
    const { library, report } = convertToLibrary(v3([
      { name: "4-4", josekis: [{ comment: "a", moves: p(15, 3, 13, 2, 12, 3) }, { comment: "b", moves: p(15, 3, 12, 2) }] },
      { name: "4-4 approach", josekis: [{ comment: "c", moves: p(15, 3, 13, 2, 11, 2) }, { comment: "d", moves: p(15, 3, 13, 2, 13, 3) }] },
      { name: "One joseki", josekis: [{ comment: "e", moves: p(15, 2, 13, 2, 16, 4) }] },
      { name: "Mixed", josekis: [{ comment: "f", moves: p(16, 2, 15, 3) }, { comment: "g", moves: p(15, 4, 13, 3) }] },
    ]));
    expect(report.groupNamesKept).toEqual(["4-4", "4-4 approach", "One joseki"]);
    expect(report.groupNamesDropped).toEqual(["Mixed"]);
    const at = (moves: Move[]) => library.positions[walk(library, 0, moves)!.at(-1)!]!;
    expect(at(p(15, 3))).toMatchObject({ start: true, name: "4-4" });
    expect(at(p(15, 3, 13, 2))).toMatchObject({ start: true, name: "4-4 approach" }); // other groups pass through it
    expect(at(p(15, 2))).toMatchObject({ start: true, name: "One joseki" });
  });

  it("drops the names of groups that land on the same position", () => {
    const { library, report } = convertToLibrary(v3([
      // (Pairs like 13,2 and 16,5 are mirror images, which rotation merges into one line, so these avoid them.)
      { name: "Hoshi", josekis: [{ comment: "a", moves: p(15, 3, 13, 2) }, { comment: "b", moves: p(15, 3, 12, 2) }] },
      { name: "4-4 too", josekis: [{ comment: "c", moves: p(15, 3, 11, 2) }, { comment: "d", moves: p(15, 3, 13, 3) }] },
    ]));
    expect(report.groupNamesClashing).toEqual(["Hoshi", "4-4 too"]);
    expect(library.positions.filter((x) => x.start)).toHaveLength(1);
  });

  it("keeps a group's first position as an end point when it is one, and reports it", () => {
    const { library, report } = convertToLibrary(v3([
      { name: "G", josekis: [{ comment: "short", moves: p(15, 3) }, { comment: "long", moves: p(15, 3, 13, 2) }] },
    ]));
    expect(report.groupNamesOnEndPoints).toEqual(["G"]);
    expect(library.positions[1]).toMatchObject({ end: true, name: "short" });
    expect(library.positions[1]!.start).toBeUndefined();
  });

  it("disables the first position only disabled joseki use, and reports disabled prefixes", () => {
    const { library, report } = convertToLibrary(v3([
      { name: "On", josekis: [
        { comment: "kept", moves: p(15, 3, 13, 2, 16, 5) },
        { comment: "off branch", enabled: false, moves: p(15, 3, 13, 2, 12, 3, 11, 3) },
        { comment: "off prefix", enabled: false, moves: p(15, 3, 13, 2) },
      ] },
      { name: "Off group", enabled: false, josekis: [{ comment: "g", moves: p(16, 2, 14, 2) }] },
    ]));
    const [, , , , branch] = walk(library, 0, p(15, 3, 13, 2, 12, 3, 11, 3))!;
    expect(library.positions[branch! - 1]!.disabled).toBe(true); // the move 12,3: the first one "kept" doesn't use
    expect(library.positions[branch!]!.disabled).toBeUndefined();
    expect(library.positions[walk(library, 0, p(16, 2))![1]!]!.disabled).toBe(true);
    expect(report.disabledPrefixes).toEqual(["On / off prefix"]);
    expect(walk(library, 0, p(15, 3, 13, 2, 16, 5))!.every((i) => !library.positions[i]!.disabled)).toBe(true);
  });

  it("cuts a line short at a move that repeats a position, so the graph never loops", () => {
    const { library, report } = convertToLibrary(v3([{ name: "A", josekis: [
      { comment: "double tenuki", moves: [play(15, 3), pass(), pass(), play(13, 2)] },
    ] }]));
    // pass, pass would return to the position after 15,3 with white to play
    expect(report.truncated).toEqual([{ joseki: "A / double tenuki", at: 2, reason: "repeats" }]);
    expect(library.positions.find((x) => x.end)).toBeDefined();
    expect(() => indexLibrary(library)).not.toThrow();
  });

  it("cuts a line short at an illegal move", () => {
    const { report } = convertToLibrary(v3([{ name: "A", josekis: [{ comment: "twice", moves: p(15, 3, 13, 2, 15, 3) }] }]));
    expect(report.truncated).toEqual([{ joseki: "A / twice", at: 2, reason: "illegal" }]);
  });

  it("drops joseki with no moves", () => {
    const { report } = convertToLibrary(v3([{ name: "A", josekis: [{ comment: "nothing", moves: [] }, { comment: "x", moves: p(15, 3) }] }]));
    expect(report.emptyJosekis).toEqual(["A / nothing"]);
  });

  it("gives the same ids every time, so stats keyed on them hold while staging converts on load", () => {
    const d = starterData();
    expect(convertToLibrary(d)).toEqual(convertToLibrary(structuredClone(d)));
  });

  it.each(Object.entries(fixtures))("keeps every enabled joseki of %s playable", (_name, raw) => {
    const data = upgradeJosekiData(raw);
    expectEveryEnabledLinePlayable(data);
  });

  it("keeps every enabled starter joseki playable, and stores shared openings once", () => {
    const data = starterData();
    const { library, report } = expectEveryEnabledLinePlayable(data);
    const totalMoves = data.groups.flatMap((g) => g.josekis).reduce((n, j) => n + j.moves.length, 0);
    expect(report.positions).toBeLessThan(totalMoves);
    expect(library.positions[0]).toEqual({ id: "0", start: true, name: "Empty board" });
  });
});

/** Every enabled old joseki, rotated, is a path of enabled positions from its start point to an end point. */
function expectEveryEnabledLinePlayable(data: JosekiData) {
  const { library, report } = convertToLibrary(data);
  const cut = new Set(report.truncated.map((t) => t.joseki));
  for (const g of data.groups) {
    for (const j of g.josekis) {
      const label = `${g.name} / ${j.comment || `#${j.id}`}`;
      if (!(g.enabled && j.enabled) || j.moves.length === 0 || cut.has(label)) continue;
      const line = canonicalOrientation(j.moves).map((m) => ({ ...m, auto: undefined })) as Move[];
      const path = walk(library, 0, line);
      expect(path, label).not.toBeNull();
      expect(path!.some((i) => library.positions[i]!.disabled), label).toBe(false);
      expect(library.positions[path!.at(-1)!]!.end, label).toBe(true);
    }
  }
  return { library, report };
}

describe("indexLibrary", () => {
  const lib = (): Library => ({
    version: 4, nextId: 3,
    positions: [{ id: "0", start: true, name: "Empty board" }, { id: "1" }, { id: "2", end: true, name: "done" }],
    moves: [[0, 1, "15,3"], [1, 2, "13,2"]],
  });

  it("works out keys and links", () => {
    const i = indexLibrary(lib());
    expect(i.children[0]).toEqual([{ move: play(15, 3), to: 1 }]);
    expect(i.byKey.get(i.keys[2]!)).toBe(2);
    expect(i.keys[1]!.endsWith("W")).toBe(true);
  });

  it("accepts an empty library", () => expect(() => indexLibrary(emptyLibrary())).not.toThrow());

  it.each([
    ["a loop", (l: Library) => { l.positions.push({ id: "3" }, { id: "4" }); l.moves.push([2, 3, "pass"], [3, 4, "pass"], [4, 2, "pass"]); }],
    ["two positions that are the same", (l: Library) => { l.positions.push({ id: "3" }); l.moves.push([0, 3, "pass"], [3, 1, "pass"]); }],
    ["a move landing on the wrong position", (l: Library) => { l.moves[1] = [1, 2, "12,2"]; l.moves.push([1, 2, "13,2"]); }],
    ["an illegal move", (l: Library) => { l.positions.push({ id: "3" }); l.moves.push([2, 3, "15,3"]); }],
    ["an unreachable position", (l: Library) => { l.positions.push({ id: "3" }); }],
    ["a start that is also an end", (l: Library) => { l.positions[2]!.start = true; }],
    ["an unnamed end point", (l: Library) => { delete l.positions[2]!.name; }],
    ["a name on an ordinary position", (l: Library) => { l.positions[1]!.name = "x"; }],
    ["a duplicate id", (l: Library) => { l.positions[2]!.id = "1"; }],
    ["a root that is not a start point", (l: Library) => { delete l.positions[0]!.start; delete l.positions[0]!.name; }],
  ])("rejects %s", (_name, breakIt) => {
    const l = lib();
    breakIt(l);
    expect(() => indexLibrary(l)).toThrow();
  });
});
