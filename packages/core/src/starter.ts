import { play, type Move } from "./moves.js";
import { setName, setStart } from "./edit.js";
import { storeMove } from "./library.js";
import starterV2 from "./starter-v2.json";
import type { Library } from "./schema.js";
import { upgradeJosekiData } from "./upgrade.js";

/** Example start points in the starter set: the moves that reach each, after rotation into the top-right corner. */
const EXAMPLE_STARTS: { name: string; moves: Move[] }[] = [
  { name: "4-4 approach", moves: [play(15, 3), play(13, 2)] },
  { name: "3-3 invasion", moves: [play(15, 3), play(16, 2)] },
];

/** The joseki a new user starts with: the old app's starter set as a graph, with two example start points. */
export function starterData(): Library {
  let lib = upgradeJosekiData(starterV2);
  for (const { name, moves } of EXAMPLE_STARTS) {
    let cur = 0;
    for (const m of moves) cur = lib.moves.find(([f, , s]) => f === cur && s === storeMove(m))![1];
    const id = lib.positions[cur]!.id;
    lib = setName(setStart(lib, id, true), id, name);
  }
  return lib;
}
