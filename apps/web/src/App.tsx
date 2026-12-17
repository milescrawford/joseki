import { PracticePage } from "./practice/PracticePage";

export function App() {
  return (
    <div className="app">
      <nav className="navbar">
        <a href="/" className="navbar-title">Joseki&nbsp;Cat</a>
        <ul className="nav-pills">
          <li><a className="active" href="/">Practice</a></li>
          <li><a className="disabled" title="Coming in the rebuild">Edit</a></li>
          <li><a className="disabled" title="Coming in the rebuild">Help</a></li>
        </ul>
      </nav>
      <PracticePage />
    </div>
  );
}
