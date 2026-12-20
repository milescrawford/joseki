import { useState } from "react";
import type { Color } from "@joseki/core";

export type Marker =
  | { kind: "last"; x: number; y: number }
  /** An outlined stone: a correct move, or a next move in the editor. */
  | { kind: "ghost"; x: number; y: number; color?: Color }
  | { kind: "cross"; x: number; y: number }
  | { kind: "label"; x: number; y: number; text: string };

type Props = {
  stones: { x: number; y: number; c: Color }[];
  markers?: Marker[];
  /** Show only the top-right corner (small screens). */
  corner?: boolean;
  /** Show only this part of the board (thumbnails). Overrides `corner`. */
  view?: { minX: number; minY: number; maxX: number; maxY: number };
  /** Color of the hover preview stone; omit to disable hover. */
  hoverColor?: Color;
  isValid?: (x: number, y: number) => boolean;
  onPlay?: (x: number, y: number) => void;
  /** Big centered message over the board. */
  message?: { text: string; tone: "neutral" | "good" | "bad" };
};

const N = 19;
const STAR = [3, 9, 15];

/** A go board drawn as SVG. Coordinates: x = column from left, y = row from top. */
export function Board({ stones, markers = [], corner, view, hoverColor, isValid, onPlay, message }: Props) {
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const viewBox = view
    ? `${view.minX - 0.6} ${view.minY - 0.6} ${view.maxX - view.minX + 1.2} ${view.maxY - view.minY + 1.2}`
    : corner ? "8.2 -0.8 10.6 10.6" : "-0.8 -0.8 19.6 19.6";
  const occupied = new Set(stones.map((s) => `${s.x},${s.y}`));

  const toPoint = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    return x >= 0 && y >= 0 && x < N && y < N ? { x, y } : null;
  };

  const showHover =
    hover && hoverColor && !occupied.has(`${hover.x},${hover.y}`) && (!isValid || isValid(hover.x, hover.y));

  return (
    <svg
      className={onPlay ? "board" : "board static"}
      viewBox={viewBox}
      // Hover preview only for a real mouse: a tap would leave it behind.
      onPointerMove={(e) => setHover(e.pointerType === "mouse" ? toPoint(e) : null)}
      onPointerLeave={() => setHover(null)}
      onPointerDown={(e) => e.pointerType !== "mouse" && setHover(null)}
      onClick={(e) => {
        const p = toPoint(e);
        if (p && onPlay) onPlay(p.x, p.y);
      }}
      role="img"
      aria-label="Go board"
    >
      <defs>
        <radialGradient id="black-stone" cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#555" />
          <stop offset="100%" stopColor="#000" />
        </radialGradient>
        <radialGradient id="white-stone" cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#fff" />
          <stop offset="100%" stopColor="#ccc" />
        </radialGradient>
      </defs>
      <g stroke="#654525" strokeWidth={1}>
        {Array.from({ length: N }, (_, i) => (
          <g key={i}>
            <line x1={0} y1={i} x2={N - 1} y2={i} vectorEffect="non-scaling-stroke" />
            <line x1={i} y1={0} x2={i} y2={N - 1} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </g>
      {STAR.flatMap((x) => STAR.map((y) => <circle key={`s${x},${y}`} cx={x} cy={y} r={0.1} fill="#531" />))}
      {stones.map((s) => (
        <circle
          key={`${s.x},${s.y}`}
          cx={s.x}
          cy={s.y}
          r={0.47}
          fill={s.c === "B" ? "url(#black-stone)" : "url(#white-stone)"}
          stroke={s.c === "B" ? "#000" : "#888"}
          strokeWidth={0.03}
        />
      ))}
      {markers.map((m, i) => {
        const onStone = stones.find((s) => s.x === m.x && s.y === m.y);
        const ink = onStone?.c === "B" ? "#fff" : "#000";
        switch (m.kind) {
          case "last":
            return <circle key={i} cx={m.x} cy={m.y} r={0.22} fill="none" stroke={ink} strokeWidth={0.06} />;
          case "ghost":
            return (
              <circle key={i} cx={m.x} cy={m.y} r={0.45} fill={m.color === "W" ? "#fff8" : m.color === "B" ? "#0006" : "none"}
                stroke="#000" strokeWidth={0.05} strokeDasharray={m.color ? undefined : "0.15 0.1"} />
            );
          case "cross":
            return (
              <g key={i} stroke="#dc3545" strokeWidth={0.12} strokeLinecap="round">
                <line x1={m.x - 0.3} y1={m.y - 0.3} x2={m.x + 0.3} y2={m.y + 0.3} />
                <line x1={m.x - 0.3} y1={m.y + 0.3} x2={m.x + 0.3} y2={m.y - 0.3} />
              </g>
            );
          case "label":
            return (
              <text key={i} x={m.x} y={m.y} fill={ink} fontSize={0.5} textAnchor="middle" dominantBaseline="central" className="board-label">
                {m.text}
              </text>
            );
        }
      })}
      {showHover && (
        <circle cx={hover!.x} cy={hover!.y} r={0.47} fill={hoverColor === "B" ? "url(#black-stone)" : "url(#white-stone)"}
          stroke={hoverColor === "B" ? "#000" : "#888"} strokeWidth={0.03} opacity={0.5} pointerEvents="none" />
      )}
      {message && (
        <text
          x={corner ? 13.7 : 9}
          y={corner ? 4.7 : 9}
          className={`board-message ${message.tone}`}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={corner ? 1.6 : 1.5}
        >
          {message.text}
        </text>
      )}
    </svg>
  );
}
