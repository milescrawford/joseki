import { moveKey, pass, type Move } from "./moves.js";
import { allSymmetries } from "./symmetry.js";
import type { JosekiData, Joseki } from "./schema.js";

/** A node of the practice tree. `done` holds the comment(s) of joseki that end here. */
export type TreeNode = {
  children: Map<string, { move: Move; node: TreeNode }>;
  done?: string;
};

const newNode = (): TreeNode => ({ children: new Map() });

/** Joseki that are enabled and in an enabled group. */
export function enabledJosekis(data: JosekiData): Joseki[] {
  return data.groups.filter((g) => g.enabled).flatMap((g) => g.josekis.filter((j) => j.enabled));
}

/** The visible corner on small screens: columns 9-18, rows 0-9 (top right). */
export function fitsSmallBoard(moves: readonly Move[]): boolean {
  return moves.every((m) => m.kind === "pass" || (m.x >= 9 && m.y <= 9));
}

/**
 * Build the practice tree: every symmetry of every enabled joseki, plus a
 * copy of each that starts with an automatic pass so white plays first.
 */
export function buildTree(data: JosekiData, opts: { smallBoard?: boolean } = {}): TreeNode {
  const sequences: { moves: Move[]; comment: string }[] = [];
  for (const j of enabledJosekis(data)) {
    for (const s of allSymmetries(j.moves)) sequences.push({ moves: s, comment: j.comment });
  }
  const withWhiteFirst = sequences.concat(
    sequences.map((s) => ({ ...s, moves: [pass(true), ...s.moves] })),
  );
  const root = newNode();
  for (const s of withWhiteFirst) {
    if (opts.smallBoard && !fitsSmallBoard(s.moves)) continue;
    let cur = root;
    for (const m of s.moves) {
      const k = moveKey(m);
      let child = cur.children.get(k);
      if (!child) {
        child = { move: m, node: newNode() };
        cur.children.set(k, child);
      }
      cur = child.node;
    }
    cur.done = cur.done ? `${cur.done} ${s.comment}` : s.comment;
  }
  return root;
}
