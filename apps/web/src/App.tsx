import { useEffect, useState } from "react";
import { initAnalytics, track } from "./analytics";
import { completeSignIn, currentSession, hadLegacySession, signOut, startSignIn } from "./auth";
import { loadConfig, signInEnabled, type AppConfig } from "./config";
import { EditPage } from "./edit/EditPage";
import { HelpPage } from "./help/HelpPage";
import { PracticePage } from "./practice/PracticePage";

type Page = "practice" | "edit" | "help";
const pageFor = (path: string): Page => (path.startsWith("/edit") ? "edit" : path.startsWith("/about") ? "help" : "practice");

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    void loadConfig().then((c) => {
      initAnalytics(c);
      if (currentSession()) track({ name: "logged_in" });
      setConfig(c);
    });
  }, []);
  const path = window.location.pathname;
  if (!config) return null;
  if (path.startsWith("/login")) return <LoginCallback config={config} />;

  const page = pageFor(path);
  const session = currentSession();
  const link = (p: Page, href: string, label: string) => <li><a className={page === p ? "active" : ""} href={href}>{label}</a></li>;
  return (
    <div className="app">
      <nav className="navbar">
        <a href="/" className="navbar-title">Joseki&nbsp;Cat</a>
        <ul className="nav-pills">
          {link("practice", "/", "Practice")}
          {link("edit", "/edit/", "Edit")}
          {link("help", "/about/", "Help")}
          {signInEnabled(config) && (
            <li>
              {session ? (
                <a onClick={() => confirm("Sign out?") && signOut(config)} title="Sign out">{session.email.split("@")[0]}</a>
              ) : (
                <a onClick={() => void startSignIn(config)}>Login</a>
              )}
            </li>
          )}
        </ul>
      </nav>
      {hadLegacySession() && signInEnabled(config) && (
        <div className="card warning">Joseki Cat has been updated. Please <a onClick={() => void startSignIn(config)} href="#">log in again</a> to load your saved joseki.</div>
      )}
      {page === "practice" && <PracticePage config={config} />}
      {page === "edit" && <EditPage config={config} />}
      {page === "help" && <HelpPage />}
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
