import { Game, type Color, type Point } from "./go.js";
import { moveKey, pass, play, type Move } from "./moves.js";
import type { TreeNode } from "./tree.js";

export type PracticeEvent =
  | { type: "stone"; color: Color; x: number; y: number; captured: Point[]; auto: boolean }
  | { type: "pass"; color: Color; auto: boolean }
  /** The player finished a joseki. */
  | { type: "success"; comment: string; playerMoves: number }
  /** The player left the joseki. `expected` are the moves that were correct. */
  | { type: "fail"; move: Move; expected: Move[] }
  /** The player's first move started no joseki. Not scored. */
  | { type: "false_start"; move: Move; expected: Move[] };

/** A stone on the board as the UI shows it. */
export type ShownStone = Point & { c: Color };

/**
 * The board the player sees after one more event is shown. Practice methods apply all their moves
 * at once; the UI replays the events with delays, so it draws from this instead of the live game.
 */
export function showEvent(stones: ShownStone[], e: PracticeEvent): ShownStone[] {
  if (e.type !== "stone") return stones;
  const gone = new Set(e.captured.map((p) => `${p.x},${p.y}`));
  return [...stones.filter((s) => !gone.has(`${s.x},${s.y}`)), { x: e.x, y: e.y, c: e.color }];
}

export type PracticeStatus = "playing" | "success" | "fail" | "false_start";

/**
 * One practice round. The player is always black; the app answers as white
 * with a random continuation from the tree. Methods return the events to
 * show, in order, so the UI can animate them with its own delays.
 */
export class Practice {
  readonly game = new Game();
  status: PracticeStatus = "playing";
  /** Every move played this round, for "open in editor" links. */
  readonly movesPlayed: Move[] = [];
  private node: TreeNode;
  private playerMoves = 0;
  private events: PracticeEvent[] = [];

  constructor(
    private readonly tree: TreeNode,
    private readonly rng: () => number = Math.random,
  ) {
    this.node = tree;
  }

  /** Begin the round: half the time white starts, otherwise play any setup stones. */
  start(): PracticeEvent[] {
    return this.run(() => {
      if (Math.floor(this.rng() * 2)) this.passMove(true);
      else this.playAutomaticMove();
    });
  }

  playerPlay(x: number, y: number): PracticeEvent[] {
    return this.run(() => this.playMove(x, y, false));
  }

  playerPass(): PracticeEvent[] {
    return this.run(() => this.passMove(false));
  }

  /** Moves that would be correct right now. */
  expectedMoves(): Move[] {
    return [...this.node.children.values()].map((c) => c.move);
  }

  private run(f: () => void): PracticeEvent[] {
    if (this.status !== "playing") return [];
    this.events = [];
    f();
    return this.events;
  }

  private choose<T>(items: T[]): T {
    return items[Math.floor(this.rng() * items.length)]!;
  }

  private playMove(x: number, y: number, auto: boolean) {
    // All setup stones at the start count as one player move for scoring.
    if (auto && this.playerMoves === 0) this.playerMoves = 1;
    else this.playerMoves += 1;

    const move = play(x, y, auto);
    const result = this.game.play(x, y, "B");
    if (!result.ok) {
      this.playerMoves -= 1;
      return;
    }
    this.movesPlayed.push(move);
    this.events.push({ type: "stone", color: "B", x, y, captured: result.captured, auto });

    const child = this.node.children.get(moveKey(move));
    if (child) {
      this.node = child.node;
      this.respond();
    } else if (this.playerMoves === 1) {
      this.end("false_start", move);
    } else {
      this.end("fail", move);
    }
  }

  private passMove(auto: boolean) {
    if (!auto) this.playerMoves += 1;
    const move = pass(auto);
    const child = this.node.children.get(moveKey(move));
    if (!child) return this.end("fail", move);
    this.game.pass("B");
    this.movesPlayed.push(move);
    this.events.push({ type: "pass", color: "B", auto });
    this.node = child.node;
    this.respond();
  }

  private respond() {
    const options = [...this.node.children.values()];
    if (options.length > 0) {
      const { move, node } = this.choose(options);
      this.node = node;
      this.movesPlayed.push(move);
      if (move.kind === "pass") {
        this.game.pass("W");
        this.events.push({ type: "pass", color: "W", auto: move.auto === true });
      } else {
        const r = this.game.play(move.x, move.y, "W");
        this.events.push({
          type: "stone", color: "W", x: move.x, y: move.y,
          captured: r.ok ? r.captured : [], auto: move.auto === true,
        });
      }
      if (this.playAutomaticMove()) return;
    }
    if (this.node.done !== undefined) {
      this.status = "success";
      this.events.push({ type: "success", comment: this.node.done, playerMoves: this.playerMoves });
    }
  }

  /** If the next black move is a setup stone, play it. Returns whether it did. */
  private playAutomaticMove(): boolean {
    const options = [...this.node.children.values()];
    if (options.length === 0) return false;
    const { move } = this.choose(options);
    if (!move.auto) return false;
    if (move.kind === "pass") this.passMove(true);
    else this.playMove(move.x, move.y, true);
    return true;
  }

  private end(status: "fail" | "false_start", move: Move) {
    this.status = status;
    this.events.push({ type: status, move, expected: this.expectedMoves() });
  }
}
