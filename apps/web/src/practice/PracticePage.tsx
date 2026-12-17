import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTree, enabledJosekis, localDate, Practice, recordFailure, recordSuccess, successRatio,
  type DayScore, type JosekiData, type Move, type PracticeEvent,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import type { AppConfig } from "../config";
import { loadJoseki, loadServerScores, saveServerScore, signedIn } from "../data";
import { loadDayScore, loadHighScore, markWelcomeSeen, saveDayScore, saveHighScore, welcomeSeen } from "../storage";
import { useElementWidth } from "./useElementWidth";

const SMALL_THRESHOLD = 600;
const MOVE_DELAY_MS = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Outcome =
  | { kind: "success"; comment: string }
  | { kind: "fail"; passWasCorrect: boolean; moves: Move[] }
  | { kind: "false_start"; moves: Move[] };

export function PracticePage({ config }: { config: AppConfig }) {
  const [data, setData] = useState<JosekiData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const enabledCount = useMemo(() => (data ? enabledJosekis(data).length : 0), [data]);
  const [boxRef, width] = useElementWidth<HTMLDivElement>();
  const small = width < SMALL_THRESHOLD;
  const tree = useMemo(() => (data ? buildTree(data, { smallBoard: small }) : null), [data, small]);

  useEffect(() => {
    loadJoseki(config).then(setData, (e: Error) => setLoadError(e.message));
    loadServerScores(config).then(
      (r) => {
        if (!r) return;
        setHigh(loadHighScore());
        setScore((s) => ({ ...s, streak: r.streak }));
      },
      (e) => console.error("Could not load scores", e),
    );
  }, [config]);

  const practice = useRef<Practice | null>(null);
  const busy = useRef(false);
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [whitePassed, setWhitePassed] = useState(false);
  const [score, setScore] = useState<DayScore>(() => loadDayScore());
  const [high, setHigh] = useState(loadHighScore);
  const [showWelcome, setShowWelcome] = useState(() => !welcomeSeen());

  /** Show events one by one, like the old app. */
  const show = useCallback(
    async (events: PracticeEvent[], delay: number) => {
      for (const e of events) {
        if (e.type === "stone") {
          if (e.color === "W" || e.auto) await sleep(delay);
          setMarkers([{ kind: "last", x: e.x, y: e.y }]);
          setWhitePassed(false);
          redraw();
        } else if (e.type === "pass") {
          if (e.color === "W" && delay > 0) setWhitePassed(true);
          setMarkers([]);
          redraw();
        } else if (e.type === "success") {
          setScore((s) => {
            const next = recordSuccess(s, { comment: e.comment, playerMoves: e.playerMoves, enabledCount });
            saveDayScore(next, localDate());
            saveHighScore(next.score);
            setHigh(loadHighScore());
            saveServerScore(config, next.score).catch((err) => console.error("Could not save score", err));
            return next;
          });
          track({ name: "practice", label: "success" });
          setOutcome({ kind: "success", comment: e.comment });
        } else {
          const ghosts: Marker[] = e.expected.flatMap((m) => (m.kind === "play" ? [{ kind: "ghost", x: m.x, y: m.y } as Marker] : []));
          const cross: Marker[] = e.move.kind === "play" && e.type === "fail" ? [{ kind: "cross", x: e.move.x, y: e.move.y }] : [];
          setMarkers([...cross, ...ghosts]);
          if (e.type === "fail") {
            setScore((s) => {
              const next = recordFailure(s);
              saveDayScore(next, localDate());
              saveServerScore(config, next.score).catch((err) => console.error("Could not save score", err));
              return next;
            });
            track({ name: "practice", label: "fail" });
            setOutcome({ kind: "fail", passWasCorrect: e.expected.some((m) => m.kind === "pass"), moves: practice.current!.movesPlayed });
          } else {
            setOutcome({ kind: "false_start", moves: practice.current!.movesPlayed });
          }
        }
      }
    },
    [enabledCount, config],
  );

  const reset = useCallback(async () => {
    if (!tree) return;
    busy.current = true;
    const p = new Practice(tree);
    practice.current = p;
    setOutcome(null);
    setMarkers([]);
    setWhitePassed(false);
    redraw();
    await show(p.start(), 0);
    busy.current = false;
  }, [tree, show]);

  useEffect(() => {
    void reset();
  }, [reset]);

  const act = async (f: (p: Practice) => PracticeEvent[]) => {
    const p = practice.current;
    if (!p || busy.current) return;
    if (p.status !== "playing") return void reset();
    busy.current = true;
    track({ name: "move" });
    await show(f(p), MOVE_DELAY_MS);
    busy.current = false;
  };

  const game = practice.current?.game;
  if (loadError) return <p className="card danger">Could not load joseki: {loadError}</p>;
  const editLink = (moves: Move[]) => `/edit/?moves=${encodeURIComponent(JSON.stringify(moves))}`;
  const message =
    outcome?.kind === "success" ? { text: "Correct!", tone: "good" as const }
    : outcome?.kind === "fail" ? { text: "Oops!", tone: "bad" as const }
    : outcome?.kind === "false_start" ? { text: "False start!", tone: "neutral" as const }
    : whitePassed ? { text: "White Passed", tone: "neutral" as const }
    : !data ? { text: "Loading...", tone: "neutral" as const }
    : undefined;

  return (
    <div className="practice">
      <div className="board-col">
        <div ref={boxRef} className="card board-bg">
          <Board
            stones={game?.stones() ?? []}
            markers={markers}
            corner={small}
            hoverColor={outcome ? undefined : "B"}
            isValid={(x, y) => game?.isValid(x, y, "B") ?? false}
            onPlay={(x, y) => act((p) => p.playerPlay(x, y))}
            message={message}
          />
        </div>
        <div className="center">
          <button className="btn" onClick={() => act((p) => p.playerPass())}>Pass / Tenuki</button>
        </div>
      </div>

      <div className="side-col">
        <div className="card">
          <div className="card-header">Score</div>
          <table className="score">
            <tbody>
              <tr><th>Score:</th><td>{score.score}</td></tr>
              <tr><th>Combo:</th><td>{score.combo}</td></tr>
              <tr><th>Variations:</th><td>{Object.keys(score.unique).length}</td></tr>
              <tr><th>Successful:</th><td>{successRatio(score)} %</td></tr>
              <tr><th>High Score:</th><td>{high}</td></tr>
              <tr><th>Daily Streak:</th><td>{score.streak}</td></tr>
            </tbody>
          </table>
        </div>
        {!signedIn() && (
          <div className="card warning">
            <div className="card-header">All Time</div>
            <p>Log in to save high score and daily streak.</p>
          </div>
        )}
        {whitePassed && !outcome && <div className="card banner warning">White Passed!</div>}
        {outcome?.kind === "fail" && (
          <div className="card danger">
            <div className="card-header">Not a correct move.</div>
            <p>Incorrect! Check the board for correct continuations.</p>
            {outcome.passWasCorrect && <p>Passing was also a correct option.</p>}
            <p><a href={editLink(outcome.moves)}>Add this variation as a new joseki</a></p>
            <p>Click the board to continue.</p>
          </div>
        )}
        {outcome?.kind === "success" && (
          <div className="card success">
            <div className="card-header">Hooray!</div>
            <p>Your comment: "{outcome.comment}"</p>
            <p>Click the board to continue.</p>
          </div>
        )}
        {outcome?.kind === "false_start" && (
          <div className="card info">
            <div className="card-header">No Joseki Start Here!</div>
            <p>No joseki currently start from this point. Check the board for correct continuations.</p>
            <p><a href={editLink(outcome.moves)}>Add this variation as a new joseki</a></p>
            <p>Click the board to continue.</p>
          </div>
        )}
      </div>

      {showWelcome && (
        <div className="modal-backdrop" onClick={() => { markWelcomeSeen(); setShowWelcome(false); }}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Welcome to Joseki Cat</h3>
            <img className="welcome-cat" src="/cat.png" alt="" />
            <p>Joseki Cat helps you memorize joseki.</p>
            <p>Click 'Edit' to enter the joseki you want to learn.</p>
            <p>Practice a little every day to keep your streak going!</p>
            <button className="btn success" onClick={() => { markWelcomeSeen(); setShowWelcome(false); }}>Let's Go!</button>
          </div>
        </div>
      )}
    </div>
  );
}
