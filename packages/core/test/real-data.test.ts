import { describe, expect, it } from "vitest";
import overlapping from "./overlapping-group-v2.json";
import { buildTree, Practice, starterData, upgradeJosekiData, type JosekiData } from "../src/index.js";

/** Seeded random numbers so failures are reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Play rounds where the player always picks a correct normal move; every round must succeed. */
function playPerfectRounds(data: JosekiData, rounds: number, smallBoard = false) {
  const tree = buildTree(data, { smallBoard });
  for (let seed = 1; seed <= rounds; seed++) {
    const rng = mulberry32(seed);
    const p = new Practice(tree, rng);
    p.start();
    let guard = 0;
    while (p.status === "playing" && guard++ < 100) {
      const options = p.expectedMoves().filter((m) => !m.auto);
      expect(options.length, `seed ${seed}: stuck with no player move`).toBeGreaterThan(0);
      const m = options[Math.floor(rng() * options.length)]!;
      if (m.kind === "pass") p.playerPass();
      else p.playerPlay(m.x, m.y);
    }
    expect(p.status, `seed ${seed}`).toBe("success");
  }
}

describe("practice with real joseki sets", () => {
  it("the starter set can always be completed", () => playPerfectRounds(starterData(), 300));
  it("works on a small board", () => playPerfectRounds(starterData(), 100, true));
  it("handles overlapping setup-stone joseki", () => {
    const d = upgradeJosekiData({ version: 2, groups: [overlapping], userSettings: { allowUnrestrictedAutoStones: true } });
    playPerfectRounds(d, 300);
  });
});
