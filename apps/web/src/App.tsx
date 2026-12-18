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
  const [menuOpen, setMenuOpen] = useState(false);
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
  const link = (p: Page, href: string, label: string) => (
    <li className="nav-item"><a className={`nav-link ${page === p ? "active" : ""}`} href={href}>{label}</a></li>
  );
  return (
    <div className="container-fluid outer">
      <div className="container-fluid px-2">
        <nav className="navbar navbar-expand navbar-dark bg-info my-2">
          <a href="/" className="navbar-title">Joseki&nbsp;Cat</a>
          <ul className={`nav nav-pills ${menuOpen ? "responsive" : ""}`}>
            {link("practice", "/", "Practice")}
            {link("edit", "/edit/", "Edit")}
            {link("help", "/about/", "Help")}
            {signInEnabled(config) && (
              <li className="nav-item">
                {session ? (
                  <a className="nav-link" onClick={() => confirm("Sign out?") && signOut(config)} title="Sign out">{session.email.split("@")[0]}</a>
                ) : (
                  <a className="nav-link" onClick={() => void startSignIn(config)}>Login</a>
                )}
              </li>
            )}
          </ul>
          <img className="nav-menu" src="/menu.png" alt="Menu" onClick={() => setMenuOpen(!menuOpen)} />
        </nav>
        {hadLegacySession() && signInEnabled(config) && (
          <div className="card border-warning mb-2 p-2">Joseki Cat has been updated. Please <a onClick={() => void startSignIn(config)} href="#">log in again</a> to load your saved joseki.</div>
        )}
        {page === "practice" && <PracticePage config={config} />}
        {page === "edit" && <EditPage config={config} />}
        {page === "help" && <HelpPage />}
      </div>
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
  return <div className="container-fluid p-2">{error ? <p>{error}. <a href="/">Back to Joseki Cat</a></p> : <p>Logging in...</p>}</div>;
}
