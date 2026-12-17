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
