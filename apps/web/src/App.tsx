import { useEffect, useState } from "react";
import { completeSignIn, currentSession, signOut, startSignIn } from "./auth";
import { loadConfig, signInEnabled, type AppConfig } from "./config";
import { PracticePage } from "./practice/PracticePage";

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => void loadConfig().then(setConfig), []);
  const path = window.location.pathname;

  if (path.startsWith("/login")) return config ? <LoginCallback config={config} /> : null;

  const session = currentSession();
  return (
    <div className="app">
      <nav className="navbar">
        <a href="/" className="navbar-title">Joseki&nbsp;Cat</a>
        <ul className="nav-pills">
          <li><a className="active" href="/">Practice</a></li>
          <li><a className="disabled" title="Coming in the rebuild">Edit</a></li>
          <li><a className="disabled" title="Coming in the rebuild">Help</a></li>
          {config && signInEnabled(config) && (
            <li>
              {session ? (
                <a onClick={() => signOut(config)} title="Sign out">{session.email.split("@")[0]}</a>
              ) : (
                <a onClick={() => void startSignIn(config)}>Login</a>
              )}
            </li>
          )}
        </ul>
      </nav>
      <PracticePage />
    </div>
  );
}

function LoginCallback({ config }: { config: AppConfig }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    completeSignIn(config).then(
      () => window.location.replace("/"),
      (e: Error) => setError(e.message),
    );
  }, [config]);
  return <div className="app">{error ? <p>{error}. <a href="/">Back to Joseki Cat</a></p> : <p>Logging in...</p>}</div>;
}
