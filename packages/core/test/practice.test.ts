import { describe, expect, it } from "vitest";
import { buildTree, Practice, play, pass, showEvent, type JosekiData, type Move } from "../src/index.js";

const one = (moves: Move[]): JosekiData => ({
  version: 3,
  settings: { allowUnrestrictedAutoStones: false },
  groups: [{ id: 1, name: "g", enabled: true, josekis: [{ id: 1, comment: "Enclose", enabled: true, moves }] }],
});

/** rng returning a fixed sequence (then 0). */
const seq = (...xs: number[]) => () => xs.shift() ?? 0;

describe("Practice", () => {
  it("succeeds when the player follows the joseki", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5), play(5, 2)])), seq(0));
    p.start();
    const ev = p.playerPlay(3, 3);
    expect(ev.map((e) => e.type)).toEqual(["stone", "stone"]);
    expect(ev[1]).toMatchObject({ color: "W", x: 2, y: 5 });
    const end = p.playerPlay(5, 2);
    expect(end.at(-1)).toEqual({ type: "success", comment: "Enclose", playerMoves: 2 });
    expect(p.status).toBe("success");
  });

  it("calls a wrong first move a false start", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5)])), seq(0));
    p.start();
    const ev = p.playerPlay(9, 9);
    expect(ev.at(-1)).toMatchObject({ type: "false_start" });
    expect(p.status).toBe("false_start");
  });

  it("fails on a wrong later move and lists the right ones", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5), play(5, 2)])), seq(0));
    p.start();
    p.playerPlay(3, 3);
    const ev = p.playerPlay(9, 9);
    expect(ev.at(-1)).toEqual({ type: "fail", move: play(9, 9), expected: [play(5, 2)] });
  });

  it("lets white start half the time", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5)])), seq(0.9, 0));
    const ev = p.start();
    expect(ev[0]).toEqual({ type: "pass", color: "B", auto: true });
    expect(ev[1]).toMatchObject({ type: "stone", color: "W", x: 3, y: 3 });
  });

  it("handles passes (tenuki)", () => {
    const p = new Practice(buildTree(one([play(3, 2), pass(), play(2, 4)])), seq(0));
    p.start();
    expect(p.playerPlay(3, 2).at(-1)).toMatchObject({ type: "pass", color: "W" });
    expect(p.playerPlay(2, 4).at(-1)).toMatchObject({ type: "success" });
  });

  it("plays setup stones automatically", () => {
    const p = new Practice(buildTree(one([play(15, 3, true), play(16, 5, true), play(13, 2), play(16, 3)])), seq(0));
    const ev = p.start();
    expect(ev.map((e) => (e.type === "stone" ? `${e.color}${e.auto ? "a" : ""}` : e.type))).toEqual(["Ba", "Wa"]);
    expect(p.playerPlay(13, 2).at(-1)).toMatchObject({ type: "success", playerMoves: 2 });
  });

  it("ignores illegal clicks", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5), play(5, 2)])), seq(0));
    p.start();
    p.playerPlay(3, 3);
    expect(p.playerPlay(2, 5)).toEqual([]);
    expect(p.status).toBe("playing");
  });
});

describe("showEvent", () => {
  it("adds the played stone and removes captured ones", () => {
    const before = [{ x: 0, y: 1, c: "W" as const }, { x: 1, y: 0, c: "B" as const }];
    const after = showEvent(before, { type: "stone", color: "B", x: 0, y: 2, captured: [{ x: 0, y: 1 }], auto: false });
    expect(after).toEqual([{ x: 1, y: 0, c: "B" }, { x: 0, y: 2, c: "B" }]);
    expect(before).toHaveLength(2);
  });

  it("leaves the board alone for other events", () => {
    const before = [{ x: 3, y: 3, c: "B" as const }];
    expect(showEvent(before, { type: "pass", color: "W", auto: false })).toBe(before);
  });

  it("replaying a round's events gives the game's final board", () => {
    const p = new Practice(buildTree(one([play(3, 3), play(2, 5), play(5, 2)])), seq(0));
    let shown = p.start().reduce(showEvent, [] as ReturnType<typeof p.game.stones>);
    shown = p.playerPlay(3, 3).reduce(showEvent, shown);
    expect(shown).toEqual(expect.arrayContaining(p.game.stones()));
    expect(shown).toHaveLength(p.game.stones().length);
  });
});
