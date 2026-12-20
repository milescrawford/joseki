import { useEffect, useMemo, useState } from "react";
import {
  deleteImpact, deleteMove, EditError, indexLibrary, isDeadEnd, linePositions, namedPoints, parseStoredMove, pass, play, playMove,
  setComment, setEnd, setName, setStart, type JosekiData, type Move,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import type { AppConfig } from "../config";
import { ConflictError, loadJoseki, saveJoseki as persist, signedIn } from "../data";

/**
 * The joseki editor: one board showing a position of the library graph. Playing a stone moves to
 * that position, creating it if it is new (or linking to it if another move order already reaches
 * it). Named start and end points are listed for jumping around. Every change is saved at once.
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
  const [filter, setFilter] = useState("");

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

  const index = useMemo(() => (lib ? indexLibrary(lib) : null), [lib]);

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

  const jump = (id: string) => {
    setLine(linePositions(index, id));
    setProblem(null);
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
      ? "Delete this move? The position is still reached another way, so nothing else is removed."
      : `Delete this move? It removes ${impact.positions} position${impact.positions === 1 ? "" : "s"}` +
        (impact.endPoints > 0 ? `, including ${impact.endPoints} end point${impact.endPoints === 1 ? "" : "s"}.` : ", none of them end points.");
    if (!confirm(msg)) return;
    edit(() => deleteMove(lib, fromId, arrival.move));
    setLine(line.slice(0, -1));
  };

  const passChild = children.find((e) => e.move.kind === "pass");
  const markers: Marker[] = [];
  if (arrival?.move.kind === "play" && game.at(arrival.move.x, arrival.move.y)) {
    markers.push({ kind: "last", x: arrival.move.x, y: arrival.move.y });
  }
  for (const e of children) {
    if (e.move.kind === "play") markers.push({ kind: "ghost", x: e.move.x, y: e.move.y, color: game.turn });
  }

  const named = namedPoints(lib).filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="row g-2">
      <div className="col-sm-8">
        <div className="card board-bg">
          <Board
            stones={game.stones()}
            markers={markers}
            hoverColor={game.turn}
            isValid={(x, y) => game.isValid(x, y)}
            onPlay={(x, y) => playHere(play(x, y))}
          />
        </div>
        <div className="text-center">
          <div className="row justify-content-center g-2 mt-1">
            <div className="col-auto">
              <button className="btn text-nowrap btn-secondary border-primary" disabled={i === 0} onClick={back}>Back</button>
            </div>
            <div className="col-auto">
              <button className="btn text-nowrap btn-secondary border-primary" disabled={i === 0} onClick={() => jump("0")}>Reset to Empty Board</button>
            </div>
            <div className="col-auto">
              <button className="btn text-nowrap btn-info border-primary" onClick={() => playHere(pass())}>
                Pass / Tenuki{passChild ? " (in library)" : ""}
              </button>
            </div>
            <div className="col-auto">
              <button className="btn text-nowrap btn-warning border-primary" disabled={!arrival} onClick={deleteArrival}>Delete Move</button>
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
              {children.length > 0 && ` ${children.length} next move${children.length === 1 ? "" : "s"} marked on the board.`}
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

        <div className="card border-info mb-2">
          <div className="card-header h5">Jump To</div>
          <div className="card-body">
            <input className="form-control mb-2" type="search" placeholder="Filter by name" aria-label="Filter by name"
              value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="list-group jump-list">
              {named.map((p) => (
                <button key={p.id} type="button" className={`list-group-item list-group-item-action ${p.id === cur ? "active" : ""}`}
                  onClick={() => jump(p.id)}>
                  {p.name} <span className="badge bg-info">{p.start ? "Start" : "End"}</span>
                </button>
              ))}
              {named.length === 0 && <p className="card-text">No names match.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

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
