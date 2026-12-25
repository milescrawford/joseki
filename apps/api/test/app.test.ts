import { describe, expect, it } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { createHandler } from "../src/app.js";
import { MemoryUserStore } from "../src/store.js";

function event(method: string, path: string, opts: { body?: unknown; query?: Record<string, string>; sub?: string | null } = {}) {
  const sub = opts.sub === undefined ? "user-1" : opts.sub;
  return {
    rawPath: path,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
    isBase64Encoded: false,
    queryStringParameters: opts.query,
    requestContext: {
      http: { method },
      authorizer: sub === null ? undefined : { jwt: { claims: { sub }, scopes: [] } },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

const setup = () => {
  const store = new MemoryUserStore();
  const h = createHandler(store);
  const call = async (...a: Parameters<typeof event>) => {
    const r = (await h(event(...a))) as APIGatewayProxyStructuredResultV2;
    return { status: r.statusCode, body: JSON.parse(r.body as string) };
  };
  return { store, call };
};

const v2 = { version: 2, userSettings: { allowUnrestrictedAutoStones: false }, groups: [{ name: "g", enabled: true, josekis: [{ id: 1, comment: "c", enabled: true, moves: ["3,3,false", "p,false"] }] }] };

describe("API", () => {
  it("requires a signed-in user", async () => {
    const { call } = setup();
    expect((await call("GET", "/joseki", { sub: null })).status).toBe(401);
  });

  it("returns 404 before anything is saved", async () => {
    const { call } = setup();
    expect((await call("GET", "/joseki")).status).toBe(404);
    expect((await call("GET", "/scores", { query: { date: "2026-12-17" } })).status).toBe(404);
  });

  it("saves joseki in any past format and returns the current format with its revision", async () => {
    const { call } = setup();
    const put = await call("PUT", "/joseki", { body: { data: v2, baseRev: 0 } });
    expect(put).toEqual({ status: 200, body: { rev: 1 } });
    const r = await call("GET", "/joseki");
    expect(r.status).toBe(200);
    expect(r.body.rev).toBe(1);
    expect(r.body.data.version).toBe(4);
    expect(r.body.data.positions.find((p: { end?: boolean }) => p.end).name).toBe("c");
  });

  it("only saves over the revision the page loaded, so another device's changes are never overwritten", async () => {
    const { call } = setup();
    await call("PUT", "/joseki", { body: { data: v2, baseRev: 0 } });
    const phone = (await call("GET", "/joseki")).body;
    const laptop = (await call("GET", "/joseki")).body;
    expect((await call("PUT", "/joseki", { body: { data: phone.data, baseRev: phone.rev } })).body).toEqual({ rev: 2 });
    const stale = await call("PUT", "/joseki", { body: { data: laptop.data, baseRev: laptop.rev } });
    expect(stale).toEqual({ status: 409, body: { error: expect.any(String), rev: 2 } });
    // A first upload can't replace a library that already exists.
    expect((await call("PUT", "/joseki", { body: { data: v2, baseRev: 0 } })).status).toBe(409);
  });

  it("converts joseki saved before the graph on load, until the first save", async () => {
    const { store, call } = setup();
    await store.put("user-1", "JOSEKI", v2);
    const r = await call("GET", "/joseki");
    expect(r.body.rev).toBe(0);
    expect(r.body.data.version).toBe(4);
    expect((await call("PUT", "/joseki", { body: { data: r.body.data, baseRev: 0 } })).body).toEqual({ rev: 1 });
    expect((await call("GET", "/joseki")).body.rev).toBe(1);
    expect(await store.get("user-1", "JOSEKI")).toEqual(v2); // the old item is kept as it was
  });

  it("keeps users apart", async () => {
    const { call } = setup();
    await call("PUT", "/joseki", { body: { data: v2, baseRev: 0 } });
    expect((await call("GET", "/joseki", { sub: "user-2" })).status).toBe(404);
  });

  it("rejects bad joseki data", async () => {
    const { call } = setup();
    expect((await call("PUT", "/joseki", { body: { data: { version: 3, groups: "nope" }, baseRev: 0 } })).status).toBe(400);
    expect((await call("PUT", "/joseki", { body: v2 })).status).toBe(400); // no baseRev
    expect((await call("PUT", "/joseki", { body: "{not json" })).status).toBe(400);
    expect((await call("PUT", "/joseki", { body: "x".repeat(4_100_000) })).status).toBe(413);
  });

  it("records scores and computes streaks", async () => {
    const { call } = setup();
    for (const [date, score] of [["2026-12-15", 10], ["2026-12-16", 20], ["2026-12-16", 25]] as const) {
      expect((await call("POST", "/scores", { body: { date, score, highScore: score } })).status).toBe(200);
    }
    expect((await call("GET", "/scores", { query: { date: "2026-12-17" } })).body).toEqual({ highScore: 25, streak: 2 });
    expect((await call("GET", "/scores", { query: { date: "2026-12-19" } })).body).toEqual({ highScore: 25, streak: 0 });
  });

  it("validates score posts", async () => {
    const { call } = setup();
    expect((await call("POST", "/scores", { body: { date: "yesterday", score: 1, highScore: 1 } })).status).toBe(400);
    expect((await call("POST", "/scores", { body: { score: 1 } })).status).toBe(400);
    expect((await call("POST", "/scores", { body: { date: "2026-12-16", score: 1, highScore: 1, today: { date: "2026-12-16" } } })).status).toBe(400);
    expect((await call("GET", "/scores", { query: { date: "soon" } })).status).toBe(400);
  });

  it("hands today's practice on to another device", async () => {
    const { call } = setup();
    const day = { sessionAttempts: 6, sessionSuccess: 5, combo: 3, score: 400, streak: 2, unique: { "12": true } };
    const today = { date: "2026-12-16", day, correct: { "12": 2 } };
    expect((await call("POST", "/scores", { body: { date: "2026-12-16", score: 400, highScore: 400, today } })).status).toBe(200);
    // A device that hadn't seen it yet saves less: the morning's practice is kept.
    const stale = { date: "2026-12-16", day: { ...day, sessionAttempts: 1, score: 50 }, correct: {} };
    expect((await call("POST", "/scores", { body: { date: "2026-12-16", score: 50, highScore: 400, today: stale } })).status).toBe(200);
    // Old clients send no today state.
    expect((await call("POST", "/scores", { body: { date: "2026-12-16", score: 60, highScore: 400 } })).status).toBe(200);
    expect((await call("GET", "/scores", { query: { date: "2026-12-16" } })).body).toEqual({ highScore: 400, streak: 1, today });
    // The next day, yesterday's practice isn't handed on.
    expect((await call("GET", "/scores", { query: { date: "2026-12-17" } })).body).toEqual({ highScore: 400, streak: 1 });
  });

  it("404s unknown routes", async () => {
    const { call } = setup();
    expect((await call("GET", "/load")).status).toBe(404);
  });
});

describe("API behind CloudFront", () => {
  it("accepts the /api prefix", async () => {
    const { call } = setup();
    expect((await call("PUT", "/api/joseki", { body: { data: v2, baseRev: 0 } })).status).toBe(200);
    expect((await call("GET", "/api/joseki")).status).toBe(200);
  });
});

import { decodeData, encodeData } from "../src/store.js";
import { play } from "@joseki/core";

describe("storage encoding", () => {
  it("round-trips and reads old plain-JSON items", () => {
    expect(decodeData(encodeData({ a: 1 }))).toEqual({ a: 1 });
    expect(decodeData('{"a":1}')).toEqual({ a: 1 });
  });

  it("fits a very large library (2,000 joseki of 15 moves)", async () => {
    const josekis = Array.from({ length: 2000 }, (_, i) => ({
      id: i + 1, comment: `Joseki number ${i} with a fairly long description of when to use it`, enabled: true,
      moves: Array.from({ length: 15 }, (_, k) => play((i + k) % 19, (i * 7 + k) % 19)),
    }));
    const data = { version: 3, settings: { allowUnrestrictedAutoStones: false }, groups: [{ id: 1, name: "g", enabled: true, josekis }] };
    expect(JSON.stringify(data).length).toBeGreaterThan(400_000);
    expect(encodeData(data).byteLength).toBeLessThan(380_000);
    const { call } = setup();
    expect((await call("PUT", "/joseki", { body: { data, baseRev: 0 } })).status).toBe(200);
  });
});
