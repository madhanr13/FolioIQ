import SignIn from "./SignIn";
import { Completed } from "./CostSummary";
import { useEffect, useState, lazy, Suspense } from "react";
import { Link, NavLink, Routes, Route, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  BriefcaseBusiness,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Star,
  NotebookPen,
  FlaskConical,
  ShieldCheck,
  Target,
  Settings,
  Moon,
  Sun,
  Menu,
  Search,
  Bell,
  Plus,
  ChevronDown,
  Download,
  X,
  PanelLeft,
  Activity,
  LogOut,
} from "lucide-react";
import { useUI, useWorkspace, Context, useBook } from "./state";
import { api, date } from "./utils";
import { Button } from "./components/ui/button";
import Dashboard from "./Dashboard";
import { Holdings, Transactions, exportCSV } from "./Ledger";
import Dialogs from "./Dialogs";
const Tools = lazy(() => import("./Tools"));
const pages = [
  ["Overview", "/", LayoutDashboard, "Portfolio"],
  ["Holdings", "/holdings", BriefcaseBusiness],
  ["Transactions", "/transactions", ArrowLeftRight],
  ["Watchlist", "/watchlist", Star],
  ["Analytics", "/analytics", ChartNoAxesCombined, "Intelligence"],
  ["Risk analyser", "/risk", ShieldCheck],
  ["Simulator", "/simulator", FlaskConical],
  ["Trading journal", "/journal", NotebookPen, "Planning"],
  ["Goals", "/goals", Target],
  ["Settings", "/settings", Settings],
];
export function Brand() {
  return (
    <Link to="/" className="brand">
      <img src="/logo.svg" alt="" />
      Folio<span>IQ</span>
    </Link>
  );
}
function Sidebar() {
  const { menu, show, open } = useUI();
  const { email } = useBook();
  return (
    <>
      {menu && (
        <button
          className="shade"
          aria-label="Close menu"
          onClick={() => show(false)}
        />
      )}
      <aside className={menu ? "shown" : ""}>
        <div className="flex items-center justify-between">
          <Brand />
          <button
            className="mobile"
            aria-label="Close navigation"
            onClick={() => show(false)}
          >
            <X />
          </button>
        </div>
        <nav>
          {pages.map(([name, url, Icon, group]) => (
            <div key={url}>
              {group && <div className="groupName">{group}</div>}
              <NavLink to={url} onClick={() => show(false)}>
                <Icon />
                {name}
              </NavLink>
            </div>
          ))}
        </nav>
        <button
          className="profile"
          onClick={() => {
            show(false);
            open("account");
          }}
        >
          <span className="avatar">{email.slice(0, 2).toUpperCase()}</span>
          <span className="truncate">
            {email.split("@")[0]}
            <small>Personal account</small>
          </span>
          <ChevronDown className="ml-auto" />
        </button>
      </aside>
    </>
  );
}
function Header() {
  const { show, open, toggle, dark } = useUI();
  const { feed, connected, online, book } = useBook();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("collapsed", collapsed);
  }, [collapsed]);
  const status = !online
    ? "Offline"
    : !feed.configured
      ? "Upstox · " + feed.status
      : !connected
        ? "Feed offline"
        : feed.status;
  return (
    <header>
      <button
        aria-label="Open navigation"
        className="mobile"
        onClick={() => show(true)}
      >
        <Menu />
      </button>
      <div className="mobile">
        <Brand />
      </div>
      <button
        className="desktop"
        aria-label="Toggle sidebar"
        onClick={() => setCollapsed(!collapsed)}
      >
        <PanelLeft />
      </button>
      <button
        className="search"
        onClick={() => open("search")}
        aria-label="Search instruments"
      >
        <Search />
        <span>Search stocks, ETFs...</span>
        <kbd>⌘ K</kbd>
      </button>
      <Link className="feed" to="/settings">
        <i />
        {status}
      </Link>
      <button aria-label="Toggle theme" onClick={toggle}>
        {dark ? <Sun /> : <Moon />}
      </button>
      <button
        className="relative"
        aria-label="Notifications"
        onClick={() => open("notifications")}
      >
        <Bell />
        {!!(book.notifications.length || feed.notice) && <i />}
      </button>
    </header>
  );
}
function Page() {
  const { pathname } = useLocation();
  const { open } = useUI();
  const { summary, book, feed, online, error } = useBook();
  const name = pages.find((p) => p[1] === pathname)?.[0] || "Overview";
  const action = {
    "/watchlist": ["Add symbol", "watch"],
    "/journal": ["New entry", "journal"],
    "/goals": ["New goal", "goals"],
  }[pathname];
  const latest = Math.max(0, ...Object.values(feed.quotes).map((q) => q.time));
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <Sidebar />
      <div className="workspace">
        <Header />
        <main>
          <div className="titleRow">
            <div>
              <h1>{pathname === "/" ? "Portfolio overview" : name}</h1>
              <p className="statusLine">
                <Activity />
                {!feed.configured
                  ? "Upstox · Market data unavailable"
                  : feed.status === "Market closed"
                    ? "Market closed · Last prices"
                    : feed.sessions.NSE?.replaceAll("_", " ") ||
                      "Market status unavailable"}
                {latest > 0 &&
                  ` · ${date(latest)}, ${new Date(latest).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST`}
              </p>
            </div>
            <div className="actions">
              {["/", "/transactions", "/holdings"].includes(pathname) && (
                <Button
                  variant="outline"
                  disabled={!book.transactions.length}
                  onClick={() => exportCSV(book.transactions)}
                >
                  <Download />
                  Export
                </Button>
              )}
              <Button onClick={() => open(action?.[1] || "transactions")}>
                <Plus />
                {action?.[0] || "Add transaction"}
              </Button>
            </div>
          </div>
          {(!online || error) && (
            <p className="notice">
              Offline or service unavailable. Displayed data may be stale.
            </p>
          )}
          {summary.warnings.length > 0 && pathname !== "/settings" && (
            <details className="notice" open={pathname === "/transactions"}>
              <summary>
                {summary.missingDate
                  ? "Reconciliation required · Missing dates or charges"
                  : "Review portfolio status"}
              </summary>
              {summary.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </details>
          )}
          {feed.notice && <p className="notice">{feed.notice.message}</p>}
          {feed.error && pathname !== "/settings" && (
            <p className="notice">{feed.error}</p>
          )}
          {feed.status !== "Market closed" &&
            Object.values(feed.quotes).some(
              (q) => Date.now() - q.time > 90000 || q.source === "cached",
            ) && (
              <p className="notice">
                Valuation includes stale or last-known prices.
              </p>
            )}
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/holdings"
                element={
                  <>
                    <Holdings />
                    <Completed />
                  </>
                }
              />
              <Route path="/transactions" element={<Transactions />} />
              <Route path="*" element={<Tools path={pathname} />} />
            </Routes>
          </Suspense>
        </main>
      </div>
      <Dialogs />
    </>
  );
}
function Loading() {
  return (
    <div className="loading">
      <img src="/logo.svg" alt="Loading portfolio" />
      <p role="status">
        Connecting to FolioIQ… A sleeping server may take a minute to start.
      </p>
      <div />
    </div>
  );
}
export default function App() {
  const state = useWorkspace();
  const { dark, open } = useUI();
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => {
    const shortcut = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        open("search");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);
  if (state.loading && state.online) return <Loading />;
  if (!state.signedIn || state.error?.status === 401)
    return <SignIn session={state.session} expired={!!state.error} />;
  if (!state.book)
    return (
      <main>
        <Brand />
        <h1>{state.online ? "Portfolio unavailable" : "You’re offline"}</h1>
        <Button onClick={() => state.refresh()}>Retry</Button>
      </main>
    );
  return (
    <Context.Provider value={state}>
      <Page />
    </Context.Provider>
  );
}
export function Account() {
  const { session, email } = useBook();
  const [error, setError] = useState("");
  return (
    <>
      <p>{email}</p>
      <Button
        onClick={async () => {
          try {
            await api("logout", {});
            session(false);
          } catch (e) {
            setError(e.message);
          }
        }}
      >
        <LogOut />
        Sign out
      </Button>
      {error}
    </>
  );
}
