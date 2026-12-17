import { describe, expect, it } from "vitest";
import { allSymmetries, buildTree, moveKey, pass, play, upgradeJosekiData, type JosekiData } from "../src/index.js";

const data = (moves: ReturnType<typeof play>[][]): JosekiData => ({
  version: 3,
  settings: { allowUnrestrictedAutoStones: false },
  groups: [{ id: 1, name: "g", enabled: true, josekis: moves.map((m, i) => ({ id: i + 1, comment: `j${i + 1}`, enabled: true, moves: m })) }],
});

describe("symmetries", () => {
  it("produces the 8 orientations of an asymmetric move", () => {
    const keys = new Set(allSymmetries([play(2, 3)]).map((s) => moveKey(s[0]!)));
    expect(keys).toEqual(new Set(["2,3:n", "2,15:n", "16,3:n", "16,15:n", "15,16:n", "3,16:n", "15,2:n", "3,2:n"]));
  });
});

describe("buildTree", () => {
  it("adds every orientation plus a white-first copy", () => {
    const tree = buildTree(data([[play(2, 3), play(3, 2)]]));
    expect(tree.children.size).toBe(9); // 8 first moves + the automatic pass
    expect(tree.children.has(moveKey(pass(true)))).toBe(true);
  });

  it("joins comments of joseki ending at the same place", () => {
    const tree = buildTree(data([[play(3, 3)], [play(3, 3)]]));
    expect(tree.children.get("3,3:n")!.node.done).toContain("j1");
    expect(tree.children.get("3,3:n")!.node.done).toContain("j2");
  });

  it("skips disabled joseki and groups", () => {
    const d = data([[play(3, 3)]]);
    d.groups[0]!.enabled = false;
    expect(buildTree(d).children.size).toBe(0);
  });

  it("keeps only top-right sequences on a small board", () => {
    const tree = buildTree(data([[play(15, 3), play(13, 2)]]), { smallBoard: true });
    for (const k of tree.children.keys()) if (k !== "p:a") expect(k).toMatch(/^1[3-8],[0-9]:n$/);
  });

  it("handles real v2 data", () => {
    const d = upgradeJosekiData(JSON.parse(JSON.stringify({ version: 2, groups: [{ name: "x", enabled: true, josekis: [{ id: 1, comment: "c", enabled: true, moves: ["3,3,true", "p,true", "16,16,false"] }] }] })));
    const tree = buildTree(d);
    expect(tree.children.has("3,3:a")).toBe(true);
  });
});
