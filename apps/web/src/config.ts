/** Runtime settings. Deployed sites get /config.json from the infrastructure; local dev can use VITE_* env vars. */
export type AppConfig = {
  stage: string;
  cognitoDomain?: string;
  cognitoClientId?: string;
};

let cached: Promise<AppConfig> | undefined;

export function loadConfig(): Promise<AppConfig> {
  cached ??= (async () => {
    try {
      const r = await fetch("/config.json", { cache: "no-store" });
      if (r.ok && r.headers.get("content-type")?.includes("json")) return (await r.json()) as AppConfig;
    } catch {
      /* fall through to local settings */
    }
    return {
      stage: "local",
      cognitoDomain: import.meta.env.VITE_COGNITO_DOMAIN,
      cognitoClientId: import.meta.env.VITE_COGNITO_CLIENT_ID,
    };
  })();
  return cached;
}

/** Sign-in works only when a Cognito client is configured. */
export const signInEnabled = (c: AppConfig) => Boolean(c.cognitoDomain && c.cognitoClientId);
