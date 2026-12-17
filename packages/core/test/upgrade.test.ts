import { describe, expect, it } from "vitest";
import fixtures from "./legacy-fixtures.json";
import { upgradeJosekiData, CURRENT_VERSION, enabledJosekis, starterData } from "../src/index.js";

const cases = Object.entries(fixtures);

describe("upgradeJosekiData", () => {
  it.each(cases)("upgrades %s to the current version", (_name, data) => {
    const d = upgradeJosekiData(data);
    expect(d.version).toBe(CURRENT_VERSION);
    expect(d.groups.length).toBeGreaterThanOrEqual(1);
    for (const g of d.groups) {
      expect(g.name.length).toBeGreaterThan(0);
      expect(typeof g.enabled).toBe("boolean");
    }
    expect(d.settings.allowUnrestrictedAutoStones).toBe(false);
  });

  it("keeps every joseki, comment and move from the original format", () => {
    const d = upgradeJosekiData(fixtures.originalJosekis);
    const all = d.groups.flatMap((g) => g.josekis);
    expect(all).toHaveLength(fixtures.originalJosekis.length);
    const orthodox = all.find((j) => j.id === 27)!;
    expect(orthodox.comment).toBe("Fuseki: Orthodox.");
    expect(orthodox.moves[0]).toEqual({ kind: "play", x: 15, y: 15 });
    const enclose = all.find((j) => j.id === 8)!;
    expect(enclose.moves[1]).toEqual({ kind: "pass" });
  });

  it("keeps setup stones and disabled groups from v2", () => {
    const d = upgradeJosekiData(fixtures.v2AutomaticStones);
    const setup = d.groups.find((g) => g.name === "Setup Stone Examples")!;
    expect(setup.enabled).toBe(false);
    const eternal = setup.josekis.find((j) => j.id === 28)!;
    expect(eternal.moves[0]).toEqual({ kind: "play", x: 0, y: 17, auto: true });
    expect(eternal.moves[20]).toEqual({ kind: "pass", auto: true });
  });

  it("gives groups unique ids", () => {
    const d = upgradeJosekiData(fixtures.v2AutomaticStones);
    expect(new Set(d.groups.map((g) => g.id)).size).toBe(d.groups.length);
  });

  it("is idempotent", () => {
    const once = upgradeJosekiData(fixtures.v1GroupedJosekis);
    expect(upgradeJosekiData(once)).toEqual(once);
  });

  it("does not modify its input", () => {
    const input = structuredClone(fixtures.v0enabledJosekis);
    upgradeJosekiData(input);
    expect(input).toEqual(fixtures.v0enabledJosekis);
  });

  it("rejects garbage", () => {
    expect(() => upgradeJosekiData(null)).toThrow();
    expect(() => upgradeJosekiData({ version: 9, groups: [] })).toThrow();
  });

  it("loads the starter set", () => {
    const d = starterData();
    expect(enabledJosekis(d).length).toBe(26); // 24 examples + 2 setup-stone examples
  });
});
