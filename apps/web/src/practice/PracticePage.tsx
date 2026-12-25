import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  correctCountsFor, endPointCount, endPointsCovered, laterToday, localDate, Practice, practiceWeight, preparePractice, recordCorrect, recordFailure, recordSuccess, selectedStarts,
  showEvent, startPoints, storeMove, successRatio, type DayScore, type PracticeEvent, type JosekiData, type Move, type ShownStone, type TodayState,
} from "@joseki/core";
import { track } from "../analytics";
import { Board, type Marker } from "../board/Board";
import type { AppConfig } from "../config";
import { loadJoseki, loadServerScores, refreshJoseki, saveServerScore, signedIn } from "../data";
import {
  loadCorrectToday, loadDayScore, loadHighScore, loadPracticeStarts, markWelcomeSeen, saveCorrectToday, saveDayScore, saveHighScore,
  savePracticeStarts, welcomeSeen,
} from "../storage";
import { CountUp } from "./CountUp";
import { useSmallBoard } from "../board/useSmallBoard";
import { useOnReturn } from "../useOnReturn";

const MOVE_DELAY_MS = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Outcome =
  | { kind: "success"; comment: string }
  | { kind: "fail"; passWasCorrect: boolean; at: string; move: Move }
  | { kind: "false_start"; at: string; move: Move };

export function PracticePage({ config }: { config: AppConfig }) {
  const [data, setData] = useState<JosekiData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const prepared = useMemo(() => (data ? preparePractice(data) : null), [data]);
  const enabledCount = useMemo(() => (prepared ? endPointCount(prepared) : 0), [prepared]);
  const [savedStarts, setSavedStarts] = useState(loadPracticeStarts);
  const starts = useMemo(() => (prepared ? selectedStarts(prepared, savedStarts) : []), [prepared, savedStarts]);
  const startList = useMemo(() => (prepared ? startPoints(prepared) : []), [prepared]);
  const toggleStart = (id: string, on: boolean) => {
    const next = on ? [...starts, id] : starts.filter((s) => s !== id);
    if (next.length === 0) return; // at least one must stay selected
    savePracticeStarts(next);
    setSavedStarts(next);
  };
  const [boxRef, small] = useSmallBoard<HTMLDivElement>();
  const [nothingToPractice, setNothingToPractice] = useState(false);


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
  /** Correct answers per joseki today: rounds lean away from these. */
  const correct = useRef(loadCorrectToday());
  const [high, setHigh] = useState(loadHighScore);
  const [showWelcome, setShowWelcome] = useState(() => !welcomeSeen());

  /** Today's practice as kept on this device (nothing yet if the day has changed). */
  const localToday = (): TodayState => {
    const date = localDate();
    return { date, day: loadDayScore(date), correct: correctCountsFor(loadCorrectToday(date), date) };
  };
  /** Carry on from `t`: show its score and lean away from its correct answers, here and on this device. */
  const carryOn = (t: TodayState) => {
    saveDayScore(t.day, t.date);
    correct.current = { date: t.date, counts: t.correct };
    saveCorrectToday(correct.current);
    setScore(t.day);
  };
  /**
   * Today's score, streak and high score: this device's, or another device's if it practiced more
   * today since. Also starts a new day's score once the date has changed.
   */
  const syncScores = () => {
    carryOn(localToday());
    loadServerScores(config).then(
      (r) => {
        if (!r) return;
        setHigh(loadHighScore());
        const t = laterToday(localToday(), r.today);
        if (t) carryOn({ ...t, day: { ...t.day, streak: r.streak } });
      },
      (e) => console.error("Could not load scores", e),
    );
  };

  useEffect(() => {
    loadJoseki(config).then(setData, (e: Error) => setLoadError(e.message));
    syncScores();
  }, [config]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from another device: pick up its joseki (a new round starts if they changed) and today's practice.
  useOnReturn(() => {
    refreshJoseki(config).then((d) => d && setData(d), (e) => console.error("Could not refresh joseki", e));
    syncScores();
  });

  /** Show events one by one, like the old app. */
  const show = useCallback(
    async (events: PracticeEvent[], delay: number) => {
      for (const e of events) {
        if (e.type === "position") {
          setShown(e.stones);
          // From a start point: mark the move that led to it.
          setMarkers(e.last ? [{ kind: "last", x: e.last.x, y: e.last.y }] : []);
          redraw();
        } else if (e.type === "stone") {
          if (e.color === "W") await sleep(delay);
          // Stone and last-move marker change in the same render.
          setShown((s) => showEvent(s, e));
          setMarkers([{ kind: "last", x: e.x, y: e.y }]);
          setWhitePassed(false);
          redraw();
        } else if (e.type === "pass") {
          if (e.color === "W" && delay > 0) setWhitePassed(true);
          if (e.color === "W") await sleep(delay);
          setMarkers([]);
          redraw();
        } else if (e.type === "success") {
          correct.current = recordCorrect(correct.current, e.id, localDate());
          saveCorrectToday(correct.current);
          setScore((s) => {
            // Stats key on the end point's id; the name is what the player sees.
            const next = recordSuccess(s, { comment: e.id, playerMoves: e.playerMoves, enabledCount });
            saveDayScore(next, localDate());
            saveHighScore(next.score);
            setHigh(loadHighScore());
            saveServerScore(config, { date: localDate(), day: next, correct: correct.current.counts })
              .catch((err) => console.error("Could not save score", err));
            return next;
          });
          track({ name: "practice", label: "success" });
          setOutcome({ kind: "success", comment: e.name ?? "" });
        } else {
          const ghosts: Marker[] = e.expected.flatMap((m) => (m.kind === "play" ? [{ kind: "ghost", x: m.x, y: m.y } as Marker] : []));
          const cross: Marker[] = e.move.kind === "play" && e.type === "fail" ? [{ kind: "cross", x: e.move.x, y: e.move.y }] : [];
          setMarkers([...cross, ...ghosts]);
          if (e.type === "fail") {
            setScore((s) => {
              const next = recordFailure(s);
              saveDayScore(next, localDate());
              saveServerScore(config, { date: localDate(), day: next, correct: correctCountsFor(correct.current, localDate()) })
                .catch((err) => console.error("Could not save score", err));
              return next;
            });
            track({ name: "practice", label: "fail" });
            setOutcome({ kind: "fail", passWasCorrect: e.expected.some((m) => m.kind === "pass"), at: e.at, move: e.libraryMove });
          } else {
            setOutcome({ kind: "false_start", at: e.at, move: e.libraryMove });
          }
        }
      }
    },
    [enabledCount, config],
  );

  const reset = useCallback(async () => {
    if (!prepared) return;
    busy.current = true;
    const counts = correctCountsFor(correct.current, localDate());
    const p = new Practice(prepared, { starts, smallBoard: small, weight: (id) => practiceWeight(counts[id] ?? 0) });
    practice.current = p;
    setOutcome(null);
    setMarkers([]);
    setShown([]);
    setWhitePassed(false);
    redraw();
    const events = p.start();
    setNothingToPractice(events.length === 0);
    await show(events, MOVE_DELAY_MS);
    busy.current = false;
  }, [prepared, starts, small, show]);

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

  if (loadError) return <p className="card border-danger p-2">Could not load joseki: {loadError}</p>;
  /** Opens the editor at the position before the wrong move, with that move played. */
  const editLink = (at: string, move: Move) => `/edit/?position=${encodeURIComponent(at)}&play=${encodeURIComponent(storeMove(move))}`;
  const message =
    outcome?.kind === "success" ? { text: "Correct!", tone: "good" as const }
    : outcome?.kind === "fail" ? { text: "Oops!", tone: "bad" as const }
    : outcome?.kind === "false_start" ? { text: "False start!", tone: "neutral" as const }
    : whitePassed ? { text: "White Passed", tone: "neutral" as const }
    : nothingToPractice ? { text: "Nothing to practice", tone: "neutral" as const }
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
            isValid={(x, y) => practice.current?.isValid(x, y) ?? false}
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
                <tr><th>Joseki Today:</th><td><CountUp value={Object.keys(score.unique).length} /></td></tr>
                <tr><th>Joseki Covered Today:</th><td><CountUp value={prepared ? endPointsCovered(prepared, score.unique) : 0} /> %</td></tr>
                <tr><th>Successful:</th><td><CountUp value={successRatio(score)} /> %</td></tr>
                <tr><th>High Score:</th><td><CountUp value={high} /></td></tr>
                <tr><th>Daily Streak:</th><td><CountUp value={score.streak} /></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        {startList.length > 1 && (
          <div className="card border-info mb-2">
            <div className="card-header h5">Practice From</div>
            <div className="card-body">
              {startList.map((s) => {
                const checked = starts.includes(s.id);
                return (
                  <div className="form-check" key={s.id}>
                    <input className="form-check-input" type="checkbox" id={`start-${s.id}`} checked={checked}
                      disabled={checked && starts.length === 1} onChange={(e) => toggleStart(s.id, e.target.checked)} />
                    <label className="form-check-label" htmlFor={`start-${s.id}`}>{s.name}</label>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {nothingToPractice && (
          <div className="card border-warning mb-2 p-2">
            {small ? "None of the chosen joseki fit the corner shown on small screens." : "Nothing to practice from the chosen start points."} Choose other start points, or add joseki on the Edit page.
          </div>
        )}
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
          <p><a href={editLink(outcome.at, outcome.move)}>Add this variation as a new joseki</a></p>
          <p className="card-text">Click the board to continue.</p>
        </>)}
        {outcome?.kind === "success" && card("success", "Hooray!", <>
          {outcome.comment && <p className="card-text">Your comment: "{outcome.comment}"</p>}
          <p className="card-text">Click the board to continue.</p>
        </>)}
        {outcome?.kind === "false_start" && card("info", "No Joseki Start Here!", <>
          <p className="card-text">No joseki currently start from this point. Check the board for correct continuations.</p>
          <p><a href={editLink(outcome.at, outcome.move)}>Add this variation as a new joseki</a></p>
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
