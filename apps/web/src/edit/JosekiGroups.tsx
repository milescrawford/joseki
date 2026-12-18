import { useState } from "react";
import { thumbnailView, type Joseki, type JosekiData } from "@joseki/core";
import { Board } from "../board/Board";

type Props = {
  data: JosekiData;
  selectedId: number | null;
  onSelect: (j: Joseki, groupId: number) => void;
  onToggleGroup: (id: number) => void;
  onDeleteGroup: (id: number, name: string) => void;
};

/** All groups with a thumbnail card per joseki, sorted by description. Click a group's header to fold it. */
export function JosekiGroups({ data, selectedId, onSelect, onToggleGroup, onDeleteGroup }: Props) {
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const fold = (id: number) => setCollapsed({ ...collapsed, [id]: !collapsed[id] });
  return (
    <div className="groups">
      {data.groups.map((g) => (
        <div key={g.id} className="row g-2 mt-2">
          <div className="col-12">
            <section className="card border-info mb-3 joseki-group">
              {!g.enabled && <div className="disabled-overlay cursor--pointer" onClick={() => fold(g.id)} />}
              <div className="card-header h5 cursor--pointer group-header" onClick={() => fold(g.id)}>
                <span className={g.enabled ? "" : "joseki-group__name--disabled"}>{g.name}</span>
                <div className="joseki-group__actions" onClick={(e) => e.stopPropagation()}>
                  <button className="btn btn-secondary border-primary joseki-group__btn" onClick={() => onToggleGroup(g.id)}>Toggle Group</button>{" "}
                  <button className="btn btn-warning border-primary joseki-group__btn" onClick={() => onDeleteGroup(g.id, g.name)}>Delete Group</button>
                </div>
              </div>
              {!collapsed[g.id] && (
                <div className="d-flex flex-wrap gap-2 p-2 mt-1">
                  {[...g.josekis].sort((a, b) => a.comment.localeCompare(b.comment)).map((j) => (
                    <JosekiCard key={j.id} joseki={j} selected={j.id === selectedId} onClick={() => onSelect(j, g.id)} />
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ))}
    </div>
  );
}

function JosekiCard({ joseki, selected, onClick }: { joseki: Joseki; selected: boolean; onClick: () => void }) {
  // Thumbnails alternate colors move by move, like the old app (no captures).
  const stones = joseki.moves.flatMap((m, i) => (m.kind === "play" ? [{ x: m.x, y: m.y, c: i % 2 === 0 ? ("B" as const) : ("W" as const) }] : []));
  const unique = [...new Map(stones.map((s) => [`${s.x},${s.y}`, s])).values()];
  return (
    <button className={`joseki-card menu-card card border-primary p-1 mx-2 ${selected ? "bg-info" : ""}`} onClick={selected ? undefined : onClick}>
      {!joseki.enabled && <div className="disabled-overlay" />}
      <div className="d-flex gap-2 w-100">
        <div className="menu-board"><Board stones={unique} view={thumbnailView(joseki.moves)} /></div>
        <div>{joseki.comment}</div>
      </div>
    </button>
  );
}
