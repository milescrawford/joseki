import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteImpact, deleteMove, EditError, fitsCorner, indexLibrary, isDeadEnd, linePositions, namedPoints, parseStoredMove, pass, play, playMove, thumbnailView,
  setComment, setEnd, setName, setStart, type JosekiData, type Move,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import { useSmallBoard } from "../board/useSmallBoard";
import type { AppConfig } from "../config";
import { ConflictError, loadJoseki, refreshJoseki, saveJoseki as persist, signedIn } from "../data";
import { useOnReturn } from "../useOnReturn";

/**
 * The joseki editor: one board showing a position of the library graph. Playing a stone moves to
 * that position, creating it if it is new (or linking to it if another move order already reaches
 * it). Named start points and complete joseki (end points) are shown as thumbnail cards below the
 * board, for jumping around. Every change is saved at once. On small screens, as in practice, only the
 * top-right corner is shown, and only the named points that fit in it.
 */
export function EditPage({ config }: { config: AppConfig }) {
  const [lib, setLib] = useState<JosekiData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * The line shown on the board: position ids from the empty board to the current position (last).
   * Back steps one move up it; jumping to a named point replaces it with a way to reach that point.
   */
  const [line, setLine] = useState<string[]>(["0"]);
  const cur = line[line.length - 1]!;
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    loadJoseki(config).then(
      (d) => {
        // Links from practice: ?position=<id>&play=<x,y|pass> opens that position, with the move played.
        const q = new URLSearchParams(window.location.search);
        const at = q.get("position");
        let lib = d;
        let shown = ["0"];
        if (at && d.positions.some((p) => p.id === at)) {
          shown = linePositions(indexLibrary(d), at);
          const raw = q.get("play");
          if (raw) {
            try {
              const r = playMove(d, at, parseStoredMove(raw));
              lib = r.library;
              shown = [...shown, r.position];
            } catch {
              /* a move that no longer fits: just open the position */
            }
          }
        }
        setLib(lib);
        setLine(shown);
        if (lib !== d) void save(lib);
      },
      (e: Error) => setError(e.message),
    );
  }, [config]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from another device: show the joseki saved there, staying on this position if it still exists.
  useOnReturn(() => {
    refreshJoseki(config).then(
      (d) => {
        if (!d) return;
        const idx = indexLibrary(d);
        const at = new Map(d.positions.map((p, i) => [p.id, i]));
        // The line still holds if each step is still a move; else a way to the same position, else the empty board.
        const holds = (l: string[]) => l.every((id, k) => at.has(id) && (k === 0 || idx.parents[at.get(id)!]!.some((e) => e.from === at.get(l[k - 1]!))));
        setLib(d);
        setLine((l) => (holds(l) ? l : at.has(l[l.length - 1]!) ? linePositions(idx, l[l.length - 1]!) : ["0"]));
        setProblem(null);
      },
      (e) => console.error("Could not refresh joseki", e),
    );
  });

  const index = useMemo(() => (lib ? indexLibrary(lib) : null), [lib]);
  /** A thumbnail card per named point, sorted by name (the empty board first); built once per library change. */
  const cards = useMemo(() => {
    if (!index) return { starts: [], ends: [] };
    const all: PointCardData[] = namedPoints(index.library).map((p) => {
      const stones = index.games[index.library.positions.findIndex((x) => x.id === p.id)]!.stones();
      return { id: p.id, name: p.name, start: p.start, stones, view: thumbnailView(stones) };
    });
    const byName = (a: PointCardData, b: PointCardData) => (a.id === "0" ? -1 : b.id === "0" ? 1 : a.name.localeCompare(b.name));
    return { starts: all.filter((c) => c.start).sort(byName), ends: all.filter((c) => !c.start).sort(byName) };
  }, [index]);
  const jump = useCallback((id: string) => {
    if (!index) return;
    setLine(linePositions(index, id));
    setProblem(null);
  }, [index]);
  /** From a card further down the page: jump, and bring the board back into view. */
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [smallRef, small] = useSmallBoard<HTMLDivElement>();
  const setBoardBox = useCallback((el: HTMLDivElement | null) => {
    boardRef.current = el;
    smallRef(el);
  }, [smallRef]);
  const jumpFromCard = useCallback((id: string) => {
    jump(id);
    boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [jump]);

  if (error) return <p className="card border-danger p-2">Could not load joseki: {error}</p>;
  if (!lib || !index) return <p>Loading...</p>;

  const i = Math.max(0, lib.positions.findIndex((p) => p.id === cur));
  const pos = lib.positions[i]!;
  const game = index.games[i]!;
  const children = index.children[i]!;
  const parents = index.parents[i]!;
  /** The move that led here along the line shown. */
  const prev = line.length > 1 ? line[line.length - 2]! : undefined;
  const arrival = parents.find((p) => lib.positions[p.from]!.id === prev);

  async function save(next: JosekiData) {
    track({ name: "edit", value: next.positions.filter((p) => p.end).length });
    try {
      await persist(config, next);
    } catch (e) {
      if (e instanceof ConflictError) {
        alert(`${e.message} Reloading to show the latest version.`);
        window.location.reload();
      } else alert(`Saved in this browser, but not to your account: ${(e as Error).message}`);
    }
  }

  /** Apply an edit; show its reason if it is refused. */
  const edit = (f: () => JosekiData) => {
    try {
      const next = f();
      setProblem(null);
      if (next !== lib) {
        setLib(next);
        void save(next);
      }
    } catch (e) {
      if (e instanceof EditError) setProblem(e.message);
      else throw e;
    }
  };

  const playHere = (move: Move) => {
    try {
      const r = playMove(lib, cur, move);
      if (r.library !== lib) {
        setLib(r.library);
        void save(r.library);
      }
      setLine([...line, r.position]);
      setProblem(null);
    } catch (e) {
      if (e instanceof EditError) setProblem(e.message);
      else throw e;
    }
  };

  const back = () => {
    setProblem(null);
    if (line.length > 1) setLine(line.slice(0, -1));
  };

  const deleteArrival = () => {
    if (!arrival) return;
    const fromId = lib.positions[arrival.from]!.id;
    const impact = deleteImpact(lib, fromId, arrival.move);
    const msg = impact.positions === 0
      ? "Delete this branch? The position is still reached another way, so nothing else is removed."
      : `Delete this branch? It removes ${impact.positions} position${impact.positions === 1 ? "" : "s"}` +
        (impact.endPoints > 0 ? `, including ${impact.endPoints} end point${impact.endPoints === 1 ? "" : "s"}.` : ", none of them end points.");
    if (!confirm(msg)) return;
    edit(() => deleteMove(lib, fromId, arrival.move));
    setLine(line.slice(0, -1));
  };

  const stones = game.stones();
  // A position that doesn't fit the corner (opened from a link) is shown whole.
  const corner = small && fitsCorner(stones);
  const passChild = children.find((e) => e.move.kind === "pass");
  const markers: Marker[] = [];
  if (arrival?.move.kind === "play" && game.at(arrival.move.x, arrival.move.y)) {
    markers.push({ kind: "last", x: arrival.move.x, y: arrival.move.y });
  }
  for (const e of children) {
    if (e.move.kind === "play") markers.push({ kind: "ghost", x: e.move.x, y: e.move.y, color: game.turn });
  }


  return (
    <>
      <div className="row g-2">
        <div className="col-sm-8">
          <div className="card board-bg" ref={setBoardBox}>
            <Board
              stones={stones}
              markers={markers}
              corner={corner}
              hoverColor={game.turn}
              isValid={(x, y) => game.isValid(x, y)}
              onPlay={(x, y) => playHere(play(x, y))}
            />
          </div>
          <div className="text-center">
            <div className="row justify-content-center g-2 mt-1">
              <div className="col-auto">
                <button className="btn text-nowrap btn-secondary border-primary" disabled={i === 0} onClick={() => jump("0")}>Back to Empty</button>
              </div>
              <div className="col-auto">
                <button className="btn text-nowrap btn-secondary border-primary" disabled={i === 0} onClick={back}>Back</button>
              </div>
              <div className="col-auto">
                <button className="btn text-nowrap btn-info border-primary" onClick={() => playHere(pass())}>
                  Pass / Tenuki
                </button>
              </div>
              <div className="col-auto">
                <button className="btn text-nowrap btn-warning border-primary" disabled={!arrival} onClick={deleteArrival}>Delete Branch</button>
              </div>
            </div>
          </div>
        </div>

        <div className="col-sm-4">
          {!signedIn() && (
            <div className="card border-danger mb-3">
              <div className="card-header h5">Warning!</div>
              <div className="card-body">Joseki will only be stored locally and may be lost unless you log in.</div>
            </div>
          )}
          {problem && <div className="card border-danger mb-2 p-2">{problem}</div>}

          <div className="card border-info mb-2">
            <div className="card-header h5">This Position</div>
            <div className="card-body">
              <p className="card-text">
                {i === 0 ? "The empty board." : `${game.turn === "B" ? "Black" : "White"} to play.`}
                {parents.length > 1 && ` Reached by ${parents.length} different moves.`}
                {children.length > 0 && (passChild && children.length === 1
                  ? " 1 next move: pass / tenuki."
                  : ` ${children.length} next move${children.length === 1 ? "" : "s"}${passChild ? ", including pass/tenuki" : ""}.`)}
              </p>
              <Flag id="flag-start" label="Start point" checked={!!pos.start} disabled={i === 0 || !!pos.end}
                onChange={(v) => edit(() => setStart(lib, cur, v))} />
              <Flag id="flag-end" label="End point" checked={!!pos.end} disabled={i === 0 || !!pos.start}
                onChange={(v) => edit(() => setEnd(lib, cur, v))} />
              {pos.name !== undefined && (
                <div className="mt-2">
                  <label htmlFor="position-name">Name:</label>
                  <TextField id="position-name" key={`name-${cur}`} value={pos.name} onCommit={(v) => edit(() => setName(lib, cur, v))} />
                </div>
              )}
              <div className="mt-2">
                <label htmlFor="position-comment">Notes:</label>
                <TextField id="position-comment" key={`comment-${cur}`} multiline value={pos.comment ?? ""}
                  onCommit={(v) => edit(() => setComment(lib, cur, v))} />
              </div>
              {isDeadEnd(index, cur) && (
                <p className="card-text text-danger mt-2">
                  No moves continue from here and it isn't an end point, so practice counts reaching it as a success. Mark it as an end point, or add moves.
                </p>
              )}
            </div>
          </div>

        </div>
      </div>
      <PointCards title="Starting Points" cards={cards.starts} small={small} current={cur} onJump={jumpFromCard} />
      <PointCards title="Complete Joseki" cards={cards.ends} small={small} current={cur} onJump={jumpFromCard} />
    </>
  );
}

type PointCardData = { id: string; name: string; start: boolean; stones: { x: number; y: number; c: "B" | "W" }[]; view: ReturnType<typeof thumbnailView> };

/**
 * A box of thumbnail cards, like the old site's joseki groups; a filter appears once there are many.
 * On small screens only the cards that fit the corner are offered.
 */
function PointCards({ title, cards: all, small, current, onJump }: {
  title: string; cards: PointCardData[]; small: boolean; current: string; onJump: (id: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const cards = small ? all.filter((c) => fitsCorner(c.stones)) : all;
  const hidden = all.length - cards.length;
  const shown = cards.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <section className="card border-info mt-3 point-cards" aria-label={title}>
      <div className="card-header h5">{title}</div>
      <div className="card-body p-2">
        {cards.length > 12 && (
          <input className="form-control mb-2" type="search" placeholder="Filter by name" aria-label={`Filter ${title}`}
            value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        <div className="d-flex flex-wrap gap-2">
          {shown.map((c) => <PointCard key={c.id} card={c} selected={c.id === current} onJump={onJump} />)}
        </div>
        {cards.length === 0 && <p className="card-text">None yet.</p>}
        {cards.length > 0 && shown.length === 0 && <p className="card-text">No names match.</p>}
        {hidden > 0 && (
          <p className="card-text text-muted mt-2 mb-0">
            {hidden} more {hidden === 1 ? "doesn't" : "don't"} fit the corner shown on small screens.
          </p>
        )}
      </div>
    </section>
  );
}

/** One named point: a thumbnail of its position and its name. Skips re-drawing unless it changes. */
const PointCard = memo(function PointCard({ card, selected, onJump }: { card: PointCardData; selected: boolean; onJump: (id: string) => void }) {
  return (
    <button type="button" className={`menu-card card border-primary p-1 ${selected ? "bg-info" : ""}`}
      aria-current={selected || undefined} onClick={selected ? undefined : () => onJump(card.id)}>
      <div className="d-flex gap-2 w-100">
        <div className="menu-board"><Board stones={card.stones} view={card.view} /></div>
        <div className="menu-card__name">{card.name}</div>
      </div>
    </button>
  );
});

function Flag({ id, label, checked, disabled, onChange }: { id: string; label: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="form-check">
      <input className="form-check-input" type="checkbox" id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label className="form-check-label" htmlFor={id}>{label}</label>
    </div>
  );
}

/** A text field that saves when it loses focus (or on Enter, for one line), not on every keystroke. */
function TextField({ id, value, multiline, onCommit }: { id: string; value: string; multiline?: boolean; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onCommit(draft);
  return multiline ? (
    <textarea id={id} className="form-control" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
  ) : (
    <input id={id} className="form-control" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()} />
  );
}
