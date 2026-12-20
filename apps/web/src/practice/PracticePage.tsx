import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTree, enabledJosekis, localDate, Practice, recordFailure, recordSuccess, showEvent, successRatio,
  type DayScore, type ShownStone, type JosekiData, type Move, type PracticeEvent,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import type { AppConfig } from "../config";
import { loadJoseki, loadServerScores, saveServerScore, signedIn } from "../data";
import { loadDayScore, loadHighScore, markWelcomeSeen, saveDayScore, saveHighScore, welcomeSeen } from "../storage";
import { CountUp } from "./CountUp";
import { useElementWidth } from "./useElementWidth";
import { useMediaQuery } from "./useMediaQuery";

const SMALL_THRESHOLD = 600;
/** Below the theme's `sm` breakpoint (700px) the sidebar stacks under the board. */
const STACKED_QUERY = "(max-width: 699.98px)";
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
  const stacked = useMediaQuery(STACKED_QUERY);
  // Once the sidebar stacks, keep the corner view even though the board gets wider again.
  const small = width < SMALL_THRESHOLD || stacked;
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
  /** The stones shown so far; the game itself is already ahead while white's answer is delayed. */
  const [shown, setShown] = useState<ShownStone[]>([]);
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
          // Stone and last-move marker change in the same render.
          setShown((s) => showEvent(s, e));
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
    setShown([]);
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
  if (loadError) return <p className="card border-danger p-2">Could not load joseki: {loadError}</p>;
  const editLink = (moves: Move[]) => `/edit/?moves=${encodeURIComponent(JSON.stringify(moves))}`;
  const message =
    outcome?.kind === "success" ? { text: "Correct!", tone: "good" as const }
    : outcome?.kind === "fail" ? { text: "Oops!", tone: "bad" as const }
    : outcome?.kind === "false_start" ? { text: "False start!", tone: "neutral" as const }
    : whitePassed ? { text: "White Passed", tone: "neutral" as const }
    : !data ? { text: "Loading...", tone: "neutral" as const }
    : undefined;

  const card = (tone: string, header: string, body: React.ReactNode) => (
    <div className={`card bg-${tone} text-white mb-2`}>
      <div className="card-header h5">{header}</div>
      <div className="card-body">{body}</div>
    </div>
  );

  return (
    <div className="row g-2">
      <div className="col-sm-8 mb-2">
        <div ref={boxRef} className="card board-bg">
          <Board
            stones={shown}
            markers={markers}
            corner={small}
            hoverColor={outcome ? undefined : "B"}
            isValid={(x, y) => game?.isValid(x, y, "B") ?? false}
            onPlay={(x, y) => act((p) => p.playerPlay(x, y))}
            message={message}
          />
        </div>
        <div className="text-center">
          <button className="btn btn-info border-primary mt-2" onClick={() => act((p) => p.playerPass())}>Pass / Tenuki</button>
        </div>
      </div>

      <div className="col-sm-4">
        <div className="card border-info mb-2">
          <div className="card-header h5">Score</div>
          <div className="card-body">
            <table>
              <tbody>
                <tr><th>Score:</th><td><CountUp value={score.score} /></td></tr>
                <tr><th>Combo:</th><td><CountUp value={score.combo} /></td></tr>
                <tr><th>Variations:</th><td><CountUp value={Object.keys(score.unique).length} /></td></tr>
                <tr><th>Successful:</th><td><CountUp value={successRatio(score)} /> %</td></tr>
                <tr><th>High Score:</th><td><CountUp value={high} /></td></tr>
                <tr><th>Daily Streak:</th><td><CountUp value={score.streak} /></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        {!signedIn() && (
          <div className="card border-warning mb-2">
            <div className="card-header h5">All Time</div>
            <div className="card-body">Log in to save high score and daily streak.</div>
          </div>
        )}
        {whitePassed && !outcome && <div className="card bg-warning h5 p-2 mb-2">White Passed!</div>}
        {outcome?.kind === "fail" && card("danger", "Not a correct move.", <>
          <p className="card-text">Incorrect! Check the board for correct continuations.</p>
          {outcome.passWasCorrect && <p className="card-text">Passing was also a correct option.</p>}
          <p><a href={editLink(outcome.moves)}>Add this variation as a new joseki</a></p>
          <p className="card-text">Click the board to continue.</p>
        </>)}
        {outcome?.kind === "success" && card("success", "Hooray!", <>
          <p className="card-text">Your comment: "{outcome.comment}"</p>
          <p className="card-text">Click the board to continue.</p>
        </>)}
        {outcome?.kind === "false_start" && card("info", "No Joseki Start Here!", <>
          <p className="card-text">No joseki currently start from this point. Check the board for correct continuations.</p>
          <p><a href={editLink(outcome.moves)}>Add this variation as a new joseki</a></p>
          <p className="card-text">Click the board to continue.</p>
        </>)}
      </div>

      {showWelcome && (() => {
        const close = () => { markWelcomeSeen(); setShowWelcome(false); };
        return (
          <>
            <div className="modal-backdrop fade show" />
            <div className="modal fade show d-block" tabIndex={-1} role="dialog" onClick={close}>
              <div className="modal-dialog modal-dialog-centered" role="document" onClick={(e) => e.stopPropagation()}>
                <div className="modal-content">
                  <div className="modal-header"><h5 className="modal-title">Welcome to Joseki Cat</h5></div>
                  <div className="modal-body">
                    <img className="welcome-cat" src="/cat.png" alt="" />
                    <p>Joseki Cat helps you memorize joseki.</p>
                    <p>Click 'Edit' to enter the joseki you want to learn.</p>
                    <p>Practice a little every day to keep your streak going!</p>
                  </div>
                  <div className="modal-footer">
                    <button type="button" className="btn border-primary btn-success" onClick={close}>Let's Go!</button>
                  </div>
                </div>
              </div>
            </div>
          </>
        );
      })()}
    </div>
  );
}
