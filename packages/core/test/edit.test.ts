import { describe, expect, it } from "vitest";
import {
  deleteImpact, deleteMove, EditError, emptyLibrary, indexLibrary, isDeadEnd, linePositions, namedPoints, pass, pathTo, play,
  playMove, setComment, setEnd, setName, setStart, thumbnailView, type Library, type Move,
} from "../src/index.js";

/** Play a line from the root, creating positions as needed; returns the library and the last position's id. */
function line(lib: Library, moves: Move[], from = "0"): { lib: Library; id: string } {
  let id = from;
  for (const m of moves) ({ library: lib, position: id } = playMove(lib, id, m));
  return { lib, id };
}
const p = (...xy: number[]): Move[] => xy.reduce<Move[]>((out, v, i) => (i % 2 ? [...out, play(xy[i - 1]!, v)] : out), []);

describe("playMove", () => {
  it("creates new positions with fresh ids, and follows moves that exist", () => {
    let { lib, id } = line(emptyLibrary(), p(15, 3, 13, 2));
    expect(lib.positions.map((x) => x.id)).toEqual(["0", "1", "2"]);
    expect(id).toBe("2");
    const again = playMove(lib, "1", play(13, 2));
    expect(again).toMatchObject({ position: "2", created: false });
    expect(again.library).toBe(lib);
  });

  it("links a transposition to the existing position instead of copying it", () => {
    let { lib } = line(emptyLibrary(), p(15, 3, 13, 2, 16, 5));
    const before = lib.positions.length;
    const r = line(lib, p(16, 5, 13, 2, 15, 3));
    expect(r.id).toBe("3"); // the same position as the first line's end
    expect(r.lib.positions.length).toBe(before + 2); // only the two new intermediate positions
    expect(indexLibrary(r.lib).parents[3]).toHaveLength(2);
  });

  it("refuses illegal moves and moves that repeat a position", () => {
    const { lib, id } = line(emptyLibrary(), p(15, 3));
    expect(() => playMove(lib, id, play(15, 3))).toThrow(EditError);
    const passed = line(lib, [pass()], id);
    expect(() => playMove(passed.lib, passed.id, pass())).toThrow("repeats");
  });

  it("never reuses an id, even after a delete", () => {
    let { lib } = line(emptyLibrary(), p(15, 3, 13, 2));
    lib = deleteMove(lib, "1", play(13, 2));
    expect(line(lib, p(16, 5), "1").id).toBe("3");
  });
});

describe("flags, names and comments", () => {
  const base = () => line(emptyLibrary(), p(15, 3, 13, 2));

  it("names start and end points by default and keeps names only on them", () => {
    let { lib, id } = base();
    lib = setEnd(lib, id, true);
    expect(lib.positions[2]).toMatchObject({ end: true, name: "#2" });
    lib = setName(lib, id, "  Knight approach  ");
    expect(lib.positions[2]!.name).toBe("Knight approach");
    lib = setName(lib, id, "");
    expect(lib.positions[2]!.name).toBe("#2");
    lib = setEnd(lib, id, false);
    expect(lib.positions[2]).toEqual({ id: "2" });
    expect(() => setName(lib, id, "x")).toThrow(EditError);
    expect(() => indexLibrary(lib)).not.toThrow();
  });

  it("never lets a position be both a start and an end point", () => {
    let { lib, id } = base();
    lib = setStart(lib, id, true);
    expect(() => setEnd(lib, id, true)).toThrow("both");
    lib = setEnd(setStart(lib, id, false), id, true);
    expect(() => setStart(lib, id, true)).toThrow("both");
  });

  it("keeps the empty board a start point that can't be an end point", () => {
    const lib = emptyLibrary();
    expect(() => setStart(lib, "0", false)).toThrow(EditError);
    expect(() => setEnd(lib, "0", true)).toThrow(EditError);
    expect(setName(lib, "0", "Open board").positions[0]!.name).toBe("Open board");
  });

  it("sets or clears comments", () => {
    let { lib } = base();
    lib = setComment(lib, "1", "Common");
    expect(lib.positions[1]!.comment).toBe("Common");
    lib = setComment(lib, "1", "  ");
    expect(lib.positions[1]!.comment).toBeUndefined();
  });

  it("lists named points in library order", () => {
    let { lib } = base();
    lib = setEnd(lib, "2", true);
    lib = setStart(lib, "1", true);
    expect(namedPoints(lib)).toEqual([
      { id: "0", name: "Empty board", start: true, end: false },
      { id: "1", name: "#1", start: true, end: false },
      { id: "2", name: "#2", start: false, end: true },
    ]);
  });
});

describe("deleteMove", () => {
  it("removes positions left unreachable and says first how many end points go", () => {
    let { lib } = line(emptyLibrary(), p(15, 3, 13, 2, 16, 5));
    lib = setEnd(lib, "3", true);
    ({ lib } = line(lib, p(12, 2), "2"));
    lib = setEnd(lib, "4", true);
    expect(deleteImpact(lib, "1", play(13, 2))).toEqual({ positions: 3, endPoints: 2 });
    lib = deleteMove(lib, "1", play(13, 2));
    expect(lib.positions.map((x) => x.id)).toEqual(["0", "1"]);
    expect(lib.moves).toEqual([[0, 1, "15,3"]]);
    expect(() => indexLibrary(lib)).not.toThrow();
  });

  it("keeps a position that another move still reaches", () => {
    let { lib } = line(emptyLibrary(), p(15, 3, 13, 2, 16, 5));
    ({ lib } = line(lib, p(16, 5, 13, 2, 15, 3)));
    expect(deleteImpact(lib, "2", play(16, 5))).toEqual({ positions: 0, endPoints: 0 });
    lib = deleteMove(lib, "2", play(16, 5));
    expect(lib.positions.some((x) => x.id === "3")).toBe(true);
    expect(() => indexLibrary(lib)).not.toThrow();
  });
});

describe("helpers", () => {
  it("finds the moves to a position and flags dead ends", () => {
    let { lib } = line(emptyLibrary(), p(15, 3, 13, 2));
    const index = indexLibrary(lib);
    expect(pathTo(index, "2")).toEqual(p(15, 3, 13, 2));
    expect(linePositions(index, "2")).toEqual(["0", "1", "2"]);
    expect(linePositions(index, "0")).toEqual(["0"]);
    expect(isDeadEnd(index, "2")).toBe(true);
    expect(isDeadEnd(index, "1")).toBe(false);
    expect(isDeadEnd(index, "0")).toBe(false);
    lib = setEnd(lib, "2", true);
    expect(isDeadEnd(indexLibrary(lib), "2")).toBe(false);
  });
});

describe("thumbnailView", () => {
  it("frames a corner joseki as a square that includes the corner", () => {
    const v = thumbnailView([{ x: 15, y: 3 }, { x: 13, y: 2 }, { x: 16, y: 5 }]);
    expect(v.maxX).toBe(18);
    expect(v.minY).toBe(0);
    expect(v.maxX - v.minX).toBe(v.maxY - v.minY);
  });

  it("shows the whole board when there are no stones", () => {
    expect(thumbnailView([])).toEqual({ minX: 0, minY: 0, maxX: 18, maxY: 18 });
  });
});
