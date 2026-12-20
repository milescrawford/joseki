import { describe, expect, it } from "vitest";
import fixtures from "./legacy-fixtures.json";
import {
  CURRENT_VERSION, indexLibrary, starterData, upgradeJosekiData, upgradeToV3, upgradeWithReport,
} from "../src/index.js";

const cases = Object.entries(fixtures);

describe("upgradeToV3 (every format before the graph)", () => {
  it.each(cases)("upgrades %s to format 3", (_name, data) => {
    const d = upgradeToV3(data);
    expect(d.version).toBe(3);
    expect(d.groups.length).toBeGreaterThanOrEqual(1);
    for (const g of d.groups) {
      expect(g.name.length).toBeGreaterThan(0);
      expect(typeof g.enabled).toBe("boolean");
    }
    expect(d.settings.allowUnrestrictedAutoStones).toBe(false);
  });

  it("keeps every joseki, comment and move from the original format", () => {
    const d = upgradeToV3(fixtures.originalJosekis);
    const all = d.groups.flatMap((g) => g.josekis);
    expect(all).toHaveLength(fixtures.originalJosekis.length);
    const orthodox = all.find((j) => j.id === 27)!;
    expect(orthodox.comment).toBe("Fuseki: Orthodox.");
    expect(orthodox.moves[0]).toEqual({ kind: "play", x: 15, y: 15 });
    const enclose = all.find((j) => j.id === 8)!;
    expect(enclose.moves[1]).toEqual({ kind: "pass" });
  });

  it("keeps setup stones and disabled groups from v2", () => {
    const d = upgradeToV3(fixtures.v2AutomaticStones);
    const setup = d.groups.find((g) => g.name === "Setup Stone Examples")!;
    expect(setup.enabled).toBe(false);
    const eternal = setup.josekis.find((j) => j.id === 28)!;
    expect(eternal.moves[0]).toEqual({ kind: "play", x: 0, y: 17, auto: true });
    expect(eternal.moves[20]).toEqual({ kind: "pass", auto: true });
  });

  it("gives groups unique ids", () => {
    const d = upgradeToV3(fixtures.v2AutomaticStones);
    expect(new Set(d.groups.map((g) => g.id)).size).toBe(d.groups.length);
  });
});

describe("upgradeJosekiData (to the current format, the graph)", () => {
  it.each(cases)("upgrades %s to a valid graph", (_name, data) => {
    const d = upgradeJosekiData(data);
    expect(d.version).toBe(CURRENT_VERSION);
    expect(() => indexLibrary(d)).not.toThrow();
    expect(d.positions[0]).toEqual({ id: "0", start: true, name: "Empty board" });
  });

  it("turns each joseki's comment into an end point's name", () => {
    const d = upgradeJosekiData(fixtures.originalJosekis);
    const names = d.positions.filter((p) => p.end).map((p) => p.name);
    expect(names).toContain("Fuseki: Orthodox.");
    expect(names).toHaveLength(fixtures.originalJosekis.length);
  });

  it("turns a turned-off group's setup stones into a start point, and keeps its joseki", () => {
    const d = upgradeJosekiData(fixtures.v2AutomaticStones);
    expect(d.positions.filter((p) => p.start).map((p) => p.name)).toContain("Setup Stone Examples");
    expect(upgradeWithReport(fixtures.v2AutomaticStones).report!.turnedOff).toBeGreaterThan(0);
  });

  it("reports what the conversion did, and nothing for data already in format 4", () => {
    const first = upgradeWithReport(fixtures.v1GroupedJosekis);
    expect(first.report).toMatchObject({ josekis: 24, endPoints: 24 });
    expect(upgradeWithReport(first.data).report).toBeNull();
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

  it("rejects garbage, unknown versions and broken graphs", () => {
    expect(() => upgradeJosekiData(null)).toThrow();
    expect(() => upgradeJosekiData({ version: 9, groups: [] })).toThrow();
    const broken = upgradeJosekiData(fixtures.v1GroupedJosekis);
    broken.moves.push([1, 1, "pass"]); // a loop
    expect(() => upgradeJosekiData(broken)).toThrow();
  });

  it("loads the starter set with its example start points", () => {
    const d = starterData();
    const starts = d.positions.filter((p) => p.start).map((p) => p.name);
    expect(starts).toEqual(expect.arrayContaining(["Empty board", "4-4 approach", "3-3 invasion", "Setup Stone Examples"]));
    expect(d.positions.filter((p) => p.end)).toHaveLength(25); // 26 joseki; two end on the same position
  });
});
