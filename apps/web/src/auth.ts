import type { AppConfig } from "./config";

/*
 * Sign-in with the Cognito hosted UI using the authorization code flow with
 * PKCE. Tokens stay in localStorage; the ID token is refreshed with the
 * refresh token when it is about to expire.
 */

const KEY = "auth";
const VERIFIER_KEY = "pkceVerifier";
const STATE_KEY = "pkceState";
/** Keys the old app used; cleared on sign-out. Old tokens never expired, so they are not reused. */
const LEGACY_KEYS = ["token", "email"];

export type Session = { idToken: string; refreshToken?: string; expiresAt: number; email: string; sub: string };

const redirectUri = () => `${window.location.origin}/login/`;

function base64url(bytes: ArrayBuffer | Uint8Array) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(bytes = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

/** Read claims from a JWT without checking it (the API checks signatures). */
export function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split(".")[1];
  if (!part) throw new Error("Bad token");
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(decodeURIComponent(escape(json)));
}

export function sessionFromTokens(t: { id_token: string; refresh_token?: string }, previousRefresh?: string): Session {
  const c = decodeJwt(t.id_token);
  return {
    idToken: t.id_token,
    refreshToken: t.refresh_token ?? previousRefresh,
    expiresAt: Number(c.exp) * 1000,
    email: String(c.email ?? ""),
    sub: String(c.sub ?? ""),
  };
}

export function currentSession(): Session | null {
  const raw = localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}

const saveSession = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s));

export async function startSignIn(c: AppConfig) {
  const verifier = randomString(48);
  const state = randomString(16);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);
  const q = new URLSearchParams({
    client_id: c.cognitoClientId!,
    response_type: "code",
    scope: "openid email",
    redirect_uri: redirectUri(),
    code_challenge_method: "S256",
    code_challenge: await pkceChallenge(verifier),
    state,
  });
  window.location.assign(`https://${c.cognitoDomain}/oauth2/authorize?${q}`);
}

async function tokenRequest(c: AppConfig, body: Record<string, string>) {
  const r = await fetch(`https://${c.cognitoDomain}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.cognitoClientId!, ...body }),
  });
  if (!r.ok) throw new Error(`Sign-in failed (${r.status})`);
  return (await r.json()) as { id_token: string; refresh_token?: string };
}

/** Finish sign-in on /login/?code=...&state=... */
export async function completeSignIn(c: AppConfig, search = window.location.search): Promise<Session> {
  const q = new URLSearchParams(search);
  const code = q.get("code");
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!code || !verifier || q.get("state") !== sessionStorage.getItem(STATE_KEY)) throw new Error("Sign-in link is invalid or expired");
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  const s = sessionFromTokens(
    await tokenRequest(c, { grant_type: "authorization_code", code, redirect_uri: redirectUri(), code_verifier: verifier }),
  );
  saveSession(s);
  return s;
}

/** A valid ID token, refreshing it if needed; null if signed out. */
export async function idToken(c: AppConfig): Promise<string | null> {
  const s = currentSession();
  if (!s) return null;
  if (s.expiresAt - Date.now() > 60_000) return s.idToken;
  if (!s.refreshToken) return null;
  try {
    const next = sessionFromTokens(await tokenRequest(c, { grant_type: "refresh_token", refresh_token: s.refreshToken }), s.refreshToken);
    saveSession(next);
    return next.idToken;
  } catch {
    signOutLocal();
    return null;
  }
}

export function signOutLocal() {
  localStorage.removeItem(KEY);
  for (const k of LEGACY_KEYS) localStorage.removeItem(k);
}

export function signOut(c: AppConfig) {
  signOutLocal();
  const q = new URLSearchParams({ client_id: c.cognitoClientId!, logout_uri: `${window.location.origin}/` });
  window.location.assign(`https://${c.cognitoDomain}/logout?${q}`);
}

/** The old app kept a never-expiring token; users who had one should sign in again once. */
export const hadLegacySession = () => localStorage.getItem("token") !== null && !currentSession();
