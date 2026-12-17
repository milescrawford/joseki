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

/** All groups with a thumbnail card per joseki, sorted by description. */
export function JosekiGroups({ data, selectedId, onSelect, onToggleGroup, onDeleteGroup }: Props) {
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  return (
    <div className="groups">
      {data.groups.map((g) => (
        <section key={g.id} className={`card group ${g.enabled ? "" : "disabled"}`}>
          <div className="group-header" onClick={() => setCollapsed({ ...collapsed, [g.id]: !collapsed[g.id] })}>
            <span className="card-header">{collapsed[g.id] ? "▸" : "▾"} {g.name}</span>
            <span onClick={(e) => e.stopPropagation()}>
              <button className="btn secondary" onClick={() => onToggleGroup(g.id)}>Toggle Group</button>{" "}
              <button className="btn warning" onClick={() => onDeleteGroup(g.id, g.name)}>Delete Group</button>
            </span>
          </div>
          {!collapsed[g.id] && (
            <div className="joseki-cards">
              {[...g.josekis].sort((a, b) => a.comment.localeCompare(b.comment)).map((j) => (
                <JosekiCard key={j.id} joseki={j} selected={j.id === selectedId} onClick={() => onSelect(j, g.id)} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function JosekiCard({ joseki, selected, onClick }: { joseki: Joseki; selected: boolean; onClick: () => void }) {
  // Thumbnails alternate colors move by move, like the old app (no captures).
  const stones = joseki.moves.flatMap((m, i) => (m.kind === "play" ? [{ x: m.x, y: m.y, c: i % 2 === 0 ? ("B" as const) : ("W" as const) }] : []));
  const unique = [...new Map(stones.map((s) => [`${s.x},${s.y}`, s])).values()];
  return (
    <button className={`joseki-card ${selected ? "selected" : ""} ${joseki.enabled ? "" : "disabled"}`} onClick={onClick}>
      <div className="thumb board-bg"><Board stones={unique} view={thumbnailView(joseki.moves)} /></div>
      <div className="joseki-comment">{joseki.comment}</div>
    </button>
  );
}
