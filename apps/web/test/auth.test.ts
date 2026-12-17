import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeJwt, pkceChallenge, sessionFromTokens } from "../src/auth";

const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

describe("auth helpers", () => {
  it("computes the S256 challenge as base64url(sha256(verifier))", async () => {
    const v = "some-verifier_with.chars~123";
    expect(await pkceChallenge(v)).toBe(createHash("sha256").update(v).digest("base64url"));
  });

  it("reads claims from an ID token", () => {
    const t = jwt({ sub: "abc", email: "a@b.c", exp: 2000000000 });
    expect(decodeJwt(t)).toMatchObject({ sub: "abc", email: "a@b.c" });
    expect(sessionFromTokens({ id_token: t }, "r1")).toEqual({ idToken: t, refreshToken: "r1", expiresAt: 2000000000000, email: "a@b.c", sub: "abc" });
  });
});
