import { useEffect, useMemo, useState } from "react";
import {
  addGroup, canAddAutoStone, canAddPass, deleteGroup, deleteGroupBlocker, deleteJoseki, deleteJosekiBlocker,
  moveNumbers, newJoseki, parseMovesParam, pass, play, replay, saveJoseki, toggleGroup, toggleGroupBlocker,
  toggleJoseki, toggleJosekiBlocker, type Joseki, type JosekiData,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import type { AppConfig } from "../config";
import { loadJoseki, saveJoseki as persist, signedIn } from "../data";
import { JosekiGroups } from "./JosekiGroups";

/** Editing state: the joseki being edited and the group it was opened from (null when new). */
type Draft = { joseki: Joseki; fromGroup: number | null; groupId: number };

export function EditPage({ config }: { config: AppConfig }) {
  const [data, setData] = useState<JosekiData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [setupStones, setSetupStones] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fresh = (d: JosekiData): Draft => ({ joseki: newJoseki(d), fromGroup: null, groupId: d.groups[0]!.id });

  useEffect(() => {
    loadJoseki(config).then(
      (d) => {
        setData(d);
        const draft = fresh(d);
        const raw = new URLSearchParams(window.location.search).get("moves");
        if (raw) {
          try {
            draft.joseki.moves = parseMovesParam(raw);
          } catch {
            /* ignore a bad link */
          }
        }
        setDraft(draft);
      },
      (e: Error) => setError(e.message),
    );
  }, [config]);

  const moves = draft?.joseki.moves ?? [];
  const { game } = useMemo(() => replay(moves), [moves]);
  const autoAllowed = data ? canAddAutoStone(moves, data.settings) : false;
  const useSetup = setupStones && autoAllowed;

  if (error) return <p className="card border-danger p-2">Could not load joseki: {error}</p>;
  if (!data || !draft) return <p>Loading...</p>;

  const commit = async (next: JosekiData, nextDraft?: Draft) => {
    setData(next);
    setDraft(nextDraft ?? fresh(next));
    track({ name: "edit", value: next.groups.reduce((n, g) => n + g.josekis.length, 0) });
    try {
      await persist(config, next);
    } catch (e) {
      alert(`Saved in this browser, but not to your account: ${(e as Error).message}`);
    }
  };

  const setMoves = (m: typeof moves) => setDraft({ ...draft, joseki: { ...draft.joseki, moves: m } });
  const addStone = (x: number, y: number) => {
    if (!game.isValid(x, y)) return;
    setMoves([...moves, play(x, y, useSetup)]);
  };
  const addPass = () => {
    if (canAddPass(moves, useSetup)) setMoves([...moves, pass(useSetup)]);
  };
  const guard = (blocker: string | null, f: () => void) => (blocker ? alert(blocker) : f());

  const numbers = moveNumbers(moves);
  const markers: Marker[] = moves.flatMap((m, i) =>
    m.kind === "play" && numbers[i] !== null && game.at(m.x, m.y) ? [{ kind: "label" as const, x: m.x, y: m.y, text: String(numbers[i]) }] : [],
  );
  const existing = draft.fromGroup !== null;

  return (
    <>
      <div className="row g-2">
        <div className="col-sm-8">
          <div className="card board-bg">
            <Board stones={game.stones()} markers={markers} hoverColor={game.turn} isValid={(x, y) => game.isValid(x, y)} onPlay={addStone} />
          </div>
          <div className="text-center">
            <div className="row">
              <div className="col mt-2 p-2" title={autoAllowed ? "" : "Setup stones can only start a joseki!"}>
                <label>
                  Stone Type:{" "}
                  <select value={useSetup ? "automatic" : "normal"} disabled={!autoAllowed} onChange={(e) => setSetupStones(e.target.value === "automatic")}>
                    <option value="normal">Normal</option>
                    <option value="automatic">Setup</option>
                  </select>
                </label>
              </div>
              <div className="col mt-2">
                <button className="btn btn-info border-primary" onClick={addPass}>{useSetup ? "Automatic Pass" : "Pass / Tenuki"}</button>
              </div>
              <div className="col mt-2">
                <button className="btn btn-secondary border-primary" onClick={() => setMoves(moves.slice(0, -1))}>Delete Last Move</button>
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
          <div className="card border-info mb-2">
            <div className="card-header h5">Current Joseki</div>
            <div className="card-body">
              <label htmlFor="comment">Description:</label>
              <textarea id="comment" value={draft.joseki.comment} onChange={(e) => setDraft({ ...draft, joseki: { ...draft.joseki, comment: e.target.value } })} />
              <label htmlFor="group">Joseki Group:</label>
              <br />
              <select id="group" value={draft.groupId} onChange={(e) => setDraft({ ...draft, groupId: Number(e.target.value) })}>
                {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
              <br />
              <br />
              <button className="btn btn-success border-primary" onClick={() => commit(saveJoseki(data, draft.joseki, draft.groupId))}>Save Joseki</button>
            </div>
          </div>
          <div className="card border-info mb-2">
            <div className="card-header h5">Add/Remove Joseki</div>
            <div className="card-body">
              <button className="btn btn-success border-primary mt-2" onClick={() => setDraft(fresh(data))}>Create New Joseki</button>{" "}
              <button className="btn btn-warning border-primary mt-2" disabled={!existing}
                onClick={() => guard(deleteJosekiBlocker(data, draft.joseki.id), () => {
                  if (confirm("Are you sure you want to delete this joseki?")) void commit(deleteJoseki(data, draft.joseki.id));
                })}>Delete This Joseki</button>{" "}
              <button className="btn btn-secondary border-primary mt-2" disabled={!existing}
                onClick={() => guard(toggleJosekiBlocker(data, draft.joseki.id), () => void commit(toggleJoseki(data, draft.joseki.id)))}>Toggle This Joseki</button>
            </div>
          </div>
          <div className="card border-info mb-2">
            <div className="card-header h5">Add Joseki Group</div>
            <div className="card-body">
              <button className="btn btn-success border-primary mt-2" onClick={() => {
                const name = prompt("Please enter a name for the new group");
                if (name === null) return;
                try {
                  void commit(addGroup(data, name), draft);
                } catch (e) {
                  alert((e as Error).message);
                }
              }}>Create New Group</button>
            </div>
          </div>
        </div>
      </div>

      <JosekiGroups
        data={data}
        selectedId={existing ? draft.joseki.id : null}
        onSelect={(j, groupId) => {
          setDraft({ joseki: structuredClone(j), fromGroup: groupId, groupId });
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onToggleGroup={(id) => guard(toggleGroupBlocker(data, id), () => void commit(toggleGroup(data, id), draft))}
        onDeleteGroup={(id, name) => guard(deleteGroupBlocker(data, id), () => {
          if (confirm(`Are you sure you want to delete group ${name} and all josekis in that group?`)) void commit(deleteGroup(data, id));
        })}
      />
    </>
  );
}
