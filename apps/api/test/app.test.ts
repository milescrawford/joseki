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

  it("saves joseki in any past format and returns the current format", async () => {
    const { call } = setup();
    expect((await call("PUT", "/joseki", { body: v2 })).status).toBe(200);
    const r = await call("GET", "/joseki");
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(3);
    expect(r.body.groups[0].josekis[0].moves).toEqual([{ kind: "play", x: 3, y: 3 }, { kind: "pass" }]);
  });

  it("keeps users apart", async () => {
    const { call } = setup();
    await call("PUT", "/joseki", { body: v2 });
    expect((await call("GET", "/joseki", { sub: "user-2" })).status).toBe(404);
  });

  it("rejects bad joseki data", async () => {
    const { call } = setup();
    expect((await call("PUT", "/joseki", { body: { version: 3, groups: "nope" } })).status).toBe(400);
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
  });

  it("404s unknown routes", async () => {
    const { call } = setup();
    expect((await call("GET", "/load")).status).toBe(404);
  });
});

describe("API behind CloudFront", () => {
  it("accepts the /api prefix", async () => {
    const { call } = setup();
    expect((await call("PUT", "/api/joseki", { body: v2 })).status).toBe(200);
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
    expect((await call("PUT", "/joseki", { body: data })).status).toBe(200);
  });
});
