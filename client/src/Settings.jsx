import { useState } from "react";
import { useBook, useUI } from "./state";
import { Button } from "./components/ui/button";
import { Radio, RefreshCw } from "lucide-react";
export const setupMessage =
  "Upstox Analytics Token is not configured. Add UPSTOX_ANALYTICS_TOKEN to the backend .env file and restart the server to enable market data.";
const time = (t) =>
  t
    ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST"
    : "Unknown";
export default function Settings() {
  const { feed, connected, refresh, email } = useBook();
  const { open, dark, toggle } = useUI();
  const [checking, setChecking] = useState(false);
  const data = [
    ["Provider", "Upstox"],
    ["Connection", feed.status],
    ["Analytics Token", feed.configured ? "Configured" : "Not configured"],
    ["Expires", time(feed.expiry)],
    [
      "Last market update",
      feed.lastUpdate ? time(feed.lastUpdate) : "No updates yet",
    ],
    ["Market WebSocket", feed.socket],
    ["Browser socket", connected ? "Connected" : "Disconnected"],
    ["NSE session", feed.sessions.NSE || "Unavailable"],
    ["BSE session", feed.sessions.BSE || "Unavailable"],
    ["Data freshness", feed.freshness],
  ];
  return (
    <>
      <section className="panel stack">
        <div className="between">
          <h2 className="flex items-center gap-2">
            <Radio />
            Market data connection
          </h2>
          <Button
            variant="outline"
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              await refresh();
              setChecking(false);
            }}
          >
            <RefreshCw />
            {checking ? "Checking…" : "Refresh status"}
          </Button>
        </div>
        {!feed.configured && (
          <p className="notice">
            {feed.status === "Owner only"
              ? "Market data is limited to the configured owner account."
              : setupMessage}
          </p>
        )}
        {feed.error && (
          <p role="alert" className="notice">
            {feed.error}
          </p>
        )}
        <dl className="marketInfo">
          {data.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          Monitoring runs only while the backend is awake. Free hosting may
          pause alerts and snapshots when idle.
        </p>
        <p>
          Use the Analytics tab in Upstox Developer Apps to generate or replace
          your token. Store it only in the server environment. Expiry reminders
          appear at 30, 7 and 1 day when the expiration time is known.
        </p>
      </section>
      <section className="panel">
        <div className="between">
          <h2>Personal workspace</h2>
          <span>{email}</span>
          <Button variant="outline" onClick={toggle}>
            {dark ? "Use light mode" : "Use dark mode"}
          </Button>
          <Button onClick={() => open("account")}>Account</Button>
        </div>
      </section>
    </>
  );
}
