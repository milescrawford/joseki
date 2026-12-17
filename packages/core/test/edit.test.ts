import { describe, expect, it } from "vitest";
import {
  addGroup, canAddAutoStone, canAddPass, deleteGroupBlocker, deleteJosekiBlocker, moveNumbers, newJoseki,
  pass, play, saveJoseki, starterData, toggleGroupBlocker, toggleJosekiBlocker,
} from "../src/index.js";

describe("edit rules", () => {
  it("only allows setup stones at the start", () => {
    const s = { allowUnrestrictedAutoStones: false };
    expect(canAddAutoStone([play(3, 3, true)], s)).toBe(true);
    expect(canAddAutoStone([play(3, 3)], s)).toBe(false);
    expect(canAddAutoStone([play(3, 3)], { allowUnrestrictedAutoStones: true })).toBe(true);
  });

  it("doesn't allow a pass as the first move of its kind", () => {
    expect(canAddPass([], false)).toBe(false);
    expect(canAddPass([play(3, 3, true)], false)).toBe(false);
    expect(canAddPass([play(3, 3)], false)).toBe(true);
  });

  it("numbers only normal stones", () => {
    expect(moveNumbers([play(1, 1, true), play(2, 2), pass(), play(3, 3)])).toEqual([null, 1, 2, 3]);
  });

  it("saves new joseki first in the chosen group, and moves edited ones", () => {
    let d = starterData();
    const j = { ...newJoseki(d), moves: [play(3, 3)] };
    d = saveJoseki(d, j, d.groups[0]!.id);
    expect(d.groups[0]!.josekis[0]).toMatchObject({ id: j.id, comment: `#${j.id}` });
    d = saveJoseki(d, { ...j, comment: "moved" }, d.groups[1]!.id);
    expect(d.groups[0]!.josekis.some((x) => x.id === j.id)).toBe(false);
    expect(d.groups[1]!.josekis[0]!.comment).toBe("moved");
  });

  it("keeps at least one joseki enabled", () => {
    const d = starterData();
    const only = { ...d, groups: [{ ...d.groups[0]!, josekis: d.groups[0]!.josekis.slice(0, 1) }] };
    const id = only.groups[0]!.josekis[0]!.id;
    expect(deleteJosekiBlocker(only, id)).not.toBeNull();
    expect(toggleJosekiBlocker(only, id)).not.toBeNull();
    expect(toggleGroupBlocker(only, only.groups[0]!.id)).not.toBeNull();
    expect(deleteGroupBlocker(only, only.groups[0]!.id)).not.toBeNull();
    expect(toggleJosekiBlocker(d, d.groups[0]!.josekis[0]!.id)).toBeNull();
  });

  it("rejects duplicate group names", () => {
    const d = starterData();
    expect(() => addGroup(d, " example joseki ")).toThrow(/already exists/);
    expect(addGroup(d, "New").groups.at(-1)).toMatchObject({ name: "New", enabled: true, josekis: [] });
  });
});

import { parseMovesParam, replay, thumbnailView } from "../src/index.js";

describe("editor helpers", () => {
  it("frames a corner joseki as a square that includes the corner", () => {
    const v = thumbnailView([play(15, 3), play(13, 2), play(16, 5)]);
    expect(v.maxX).toBe(18);
    expect(v.minY).toBe(0);
    expect(v.maxX - v.minX).toBe(v.maxY - v.minY);
  });

  it("shows the whole board for a joseki with no stones", () => {
    expect(thumbnailView([pass()])).toEqual({ minX: 0, minY: 0, maxX: 18, maxY: 18 });
  });

  it("replays moves and stops at an illegal one", () => {
    const r = replay([play(3, 3), pass(), play(3, 3)]);
    expect(r.applied).toBe(2);
    expect(r.game.stones()).toEqual([{ x: 3, y: 3, c: "B" }]);
  });

  it("reads old and new editor links", () => {
    expect(parseMovesParam(JSON.stringify(["3,3,false", "p,false"]))).toEqual([play(3, 3), pass()]);
    expect(parseMovesParam(JSON.stringify([{ kind: "play", x: 1, y: 2, auto: true }]))).toEqual([play(1, 2, true)]);
  });
});
