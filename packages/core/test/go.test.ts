import { describe, expect, it } from "vitest";
import { Game } from "../src/index.js";

describe("Game", () => {
  it("alternates turns and rejects occupied points", () => {
    const g = new Game();
    expect(g.play(3, 3).ok).toBe(true);
    expect(g.turn).toBe("W");
    expect(g.play(3, 3)).toEqual({ ok: false, reason: "occupied" });
  });

  it("captures a corner stone", () => {
    const g = new Game();
    g.play(0, 0, "W");
    g.play(1, 0, "B");
    const r = g.play(0, 1, "B");
    expect(r).toEqual({ ok: true, captured: [{ x: 0, y: 0 }] });
    expect(g.at(0, 0)).toBeNull();
  });

  it("forbids suicide", () => {
    const g = new Game();
    g.play(1, 0, "W");
    g.play(0, 1, "W");
    expect(g.play(0, 0, "B")).toEqual({ ok: false, reason: "suicide" });
  });

  it("forbids immediate ko recapture", () => {
    const g = new Game();
    // Black: (1,0) (0,1) (2,1) (1,2); White: (2,0) (3,1) (2,2); then white takes at (1,1)
    for (const [x, y] of [[1, 0], [0, 1], [1, 2]] as const) g.play(x, y, "B");
    for (const [x, y] of [[2, 0], [3, 1], [2, 2]] as const) g.play(x, y, "W");
    g.play(2, 1, "B");
    expect(g.play(1, 1, "W")).toEqual({ ok: true, captured: [{ x: 2, y: 1 }] });
    expect(g.play(2, 1, "B")).toEqual({ ok: false, reason: "ko" });
  });

  it("undoes moves and passes", () => {
    const g = new Game();
    g.play(3, 3);
    g.pass();
    expect(g.turn).toBe("B");
    g.undo();
    g.undo();
    expect(g.stones()).toEqual([]);
    expect(g.turn).toBe("B");
  });
});
