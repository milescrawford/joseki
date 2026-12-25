import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import { normalizeDate, parseToday, recordDay, streakAsOf, upgradeJosekiData, type ScoreHistory } from "@joseki/core";
import { TooLargeError, type UserStore } from "./store.js";

/** Request size cap (Lambda allows 6 MB). Stored data is gzipped; see store.ts. */
export const MAX_BODY_BYTES = 4_000_000;

type Event = APIGatewayProxyEventV2WithJWTAuthorizer;
type Result = APIGatewayProxyResultV2;

const json = (statusCode: number, body: unknown): Result => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const emptyHistory = (): ScoreHistory => ({ highScore: 0, days: [] });

function parseBody(e: Event): unknown {
  if (!e.body) throw new HttpError(400, "Missing body");
  const text = e.isBase64Encoded ? Buffer.from(e.body, "base64").toString("utf8") : e.body;
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new HttpError(413, "Too much data");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Body is not JSON");
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Routes (all need a valid Cognito ID token; API Gateway checks it):
 *   (Served under /api/ on the site, e.g. GET /api/joseki.)
 *   GET  /joseki          -> { data, rev }: the user's joseki in the current format, or 404.
 *                            rev 0 = only joseki saved before the graph exist (converted on load).
 *   PUT  /joseki          -> { data, baseRev } (data in any past format; stored as current) -> { rev },
 *                            or 409 { rev } if it was saved elsewhere since baseRev
 *   GET  /scores?date=D   -> { highScore, streak, today? } as of local date D, or 404; today: the
 *                            day's practice state as last saved, if it is from day D
 *   POST /scores          -> { date, score, highScore, today? }: record today's result (and practice state)
 */
export function createHandler(store: UserStore) {
  return async (e: Event): Promise<Result> => {
    try {
      const userId = e.requestContext.authorizer?.jwt?.claims?.sub;
      if (typeof userId !== "string" || !userId) return json(401, { error: "Not signed in" });
      // CloudFront forwards /api/* here; accept paths with or without the prefix.
      const path = e.rawPath.replace(/^\/api(?=\/)/, "");
      const route = `${e.requestContext.http.method} ${path}`;

      switch (route) {
        case "GET /joseki": {
          const library = await store.getWithRev(userId, "LIBRARY");
          if (library) return json(200, { data: upgradeJosekiData(library.value), rev: library.rev });
          const old = await store.get(userId, "JOSEKI");
          return old === undefined ? json(404, { error: "No stored joseki" }) : json(200, { data: upgradeJosekiData(old), rev: 0 });
        }
        case "PUT /joseki": {
          const body = parseBody(e) as { data?: unknown; baseRev?: unknown };
          if (!Number.isInteger(body?.baseRev) || (body.baseRev as number) < 0) throw new HttpError(400, "Expected { data, baseRev }");
          let data;
          try {
            data = upgradeJosekiData(body.data);
          } catch {
            throw new HttpError(400, "Joseki data is not valid");
          }
          const rev = await store.putIfRev(userId, "LIBRARY", data, body.baseRev as number);
          if (rev === null) {
            const current = await store.getWithRev(userId, "LIBRARY");
            return json(409, { error: "Saved from another device since this page loaded", rev: current?.rev ?? 0 });
          }
          return json(200, { rev });
        }
        case "GET /scores": {
          const date = e.queryStringParameters?.date;
          if (!date) throw new HttpError(400, "Missing date");
          let day: string;
          try {
            day = normalizeDate(date);
          } catch {
            throw new HttpError(400, "Bad date");
          }
          const h = (await store.get(userId, "SCORES")) as ScoreHistory | undefined;
          if (!h) return json(404, { error: "No stored scores" });
          const today = h.today?.date === day ? h.today : undefined;
          return json(200, { highScore: h.highScore, streak: streakAsOf(h, day), ...(today ? { today } : {}) });
        }
        case "POST /scores": {
          const b = parseBody(e) as { date?: unknown; score?: unknown; highScore?: unknown; today?: unknown };
          if (typeof b.date !== "string" || typeof b.score !== "number" || typeof b.highScore !== "number")
            throw new HttpError(400, "Expected { date, score, highScore }");
          let date: string;
          try {
            date = normalizeDate(b.date);
          } catch {
            throw new HttpError(400, "Bad date");
          }
          const today = b.today === undefined ? undefined : parseToday(b.today);
          if (b.today !== undefined && !today) throw new HttpError(400, "Bad today state");
          const h = ((await store.get(userId, "SCORES")) as ScoreHistory | undefined) ?? emptyHistory();
          await store.put(userId, "SCORES", recordDay(h, { date, score: b.score, highScore: b.highScore, today }));
          return json(200, { stored: true });
        }
        default:
          return json(404, { error: "Not found" });
      }
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      if (err instanceof TooLargeError) return json(413, { error: err.message });
      console.error(err);
      return json(500, { error: "Server error" });
    }
  };
}
