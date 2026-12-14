import { useState } from "react";
import Decimal from "decimal.js";
import { Navigate } from "react-router-dom";
import { useBook, useUI } from "./state";
import { Button } from "./components/ui/button";
import { Metrics, Performance, Allocation } from "./Dashboard";
import { Empty, Edit } from "./Ledger";
import Settings from "./Settings";
import { date, inr, pct, signed, tone } from "./utils";
import { risk } from "../../shared/analytics";
import { project } from "../../shared/scenarios";
import { keyOf, ist, sessionChange } from "../../shared/ledger";
export default function Tools({ path }) {
  const Component = {
    "/analytics": Analytics,
    "/risk": Risk,
    "/watchlist": Watch,
    "/settings": Settings,
    "/goals": Goals,
    "/journal": Journal,
    "/simulator": Simulator,
  }[path];
  return Component ? <Component /> : <Navigate to="/" replace />;
}
function Analytics() {
  const { summary: p, series } = useBook();
  const trades = p.ledger.filter((t) => t.gain != null).map((t) => t.gain);
  const wins = trades.filter((n) => n > 0),
    losses = trades.filter((n) => n < 0);
  const average = (a) =>
    a.length ? inr(a.reduce((x, y) => x + y, 0) / a.length) : "—";
  const { twr, drawdown, volatility } = risk(series);
  const [period, setPeriod] = useState("Monthly");
  const groups = new Map();
  for (let i = 1; i < series.length; i++) {
    const s = series[i],
      key = ist(s.time).slice(0, period === "Monthly" ? 7 : 4);
    if (!groups.has(key)) groups.set(key, [series[i - 1]]);
    groups.get(key).push(s);
  }
  const first = series[0]?.benchmark,
    last = series.at(-1)?.benchmark;
  return (
    <>
      <Performance />
      <Metrics
        rows={[
          ["Realized after known fees", inr(p.realized)],
          ["Unrealized", inr(p.unrealized)],
          ["Recorded costs", inr(p.fees)],
          ["Recorded dividends", inr(p.income)],
          ["Gross realized", inr(p.gross)],
        ]}
      />
      <Metrics
        rows={[
          [
            "Time-weighted",
            pct(twr),
            "Compounded daily return, end-of-day external flows",
          ],
          [
            "Nifty 50",
            series.length > 1 && first && last
              ? pct((last / first - 1) * 100)
              : "—",
            "Price return over observed dates",
          ],
          [
            "Max drawdown",
            pct(drawdown),
            "Worst decline from a flow-adjusted peak",
          ],
          [
            "Volatility",
            pct(volatility),
            "Annualized sample deviation, 20+ intervals",
          ],
          ["XIRR", pct(p.xirr), "Annualized money-weighted yield"],
        ]}
      />
      <Metrics
        rows={[
          [
            "Win rate",
            trades.length ? pct((wins.length / trades.length) * 100) : "—",
            "Positive realized sales divided by all sales",
          ],
          ["Avg. win", average(wins)],
          ["Avg. loss", average(losses)],
          ["Best sale", inr(trades.length ? Math.max(...trades) : null)],
          ["Worst sale", inr(trades.length ? Math.min(...trades) : null)],
        ]}
      />
      <section className="panel">
        <div className="between">
          <h2>Observed performance</h2>
          <select
            aria-label="Period"
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option>Monthly</option>
            <option>Yearly</option>
          </select>
        </div>
        {!groups.size && <Empty>Daily valuations required.</Empty>}
        {[...groups].reverse().map(([k, list]) => (
          <div className="row" key={k}>
            {k}
            <span>
              {date(list[0].time)} – {date(list.at(-1).time)}
            </span>
            <b>{pct(risk(list).twr)}</b>
          </div>
        ))}
      </section>
    </>
  );
}
function Risk() {
  const { summary: p, series } = useBook();
  const [drop, setDrop] = useState(10);
  const costOnly = p.markedHoldings == null;
  const exposure = costOnly ? p.grossInvested : p.markedHoldings;
  const total = p.total ?? exposure;
  const { drawdown, volatility } = risk(series);
  const loss = (value) =>
    new Decimal(value).times(drop).div(100).toDecimalPlaces(2).toNumber();
  const weight = (h) =>
    p.total > 0
      ? h.weight
      : exposure
        ? ((costOnly ? h.grossCost : h.value) / exposure) * 100
        : null;
  return (
    <>
      <Metrics
        rows={[
          [
            costOnly ? "Largest cost weight" : "Largest weight",
            total > 0 && p.holdings.length
              ? pct(Math.max(...p.holdings.map(weight))).replace("+", "")
              : "—",
            "Share of gross cost without market prices. Excludes cash if unreconciled.",
          ],
          ["Max drawdown", pct(drawdown)],
          ["Volatility", pct(volatility)],
        ]}
      />
      <div className="charts">
        <section className="panel stack">
          <h2>Stress test</h2>
          {costOnly && (
            <p>Based on acquisition cost, not market prices. Cash excluded.</p>
          )}
          <label>
            Market decline · {drop}%
            <input
              type="range"
              min="0"
              max="100"
              value={drop}
              onChange={(e) => setDrop(+e.target.value)}
            />
          </label>
          <Metrics
            rows={[
              ["Estimated loss", inr(loss(exposure))],
              [
                "Stressed value",
                inr(new Decimal(total).minus(loss(exposure)).toNumber()),
              ],
            ]}
          />
          <p>
            {p.total == null ? "Cash excluded." : "Cash stays fixed."}{" "}
            Individual losses if only one position falls:
          </p>
          {p.holdings.map((h) => (
            <div className="row" key={h.key}>
              {h.symbol}
              <span>{pct(weight(h)).replace("+", "")} weight</span>
              {inr(loss(costOnly ? h.grossCost : h.value))}
            </div>
          ))}
        </section>
        <Allocation />
      </div>
    </>
  );
}
function Simulator() {
  const { summary: p } = useBook();
  const [mode, setMode] = useState("Price change"),
    [key, setKey] = useState(""),
    [quantity, setQuantity] = useState(1),
    [price, setPrice] = useState(""),
    [change, setChange] = useState(-10);
  const sales = p.ledger.filter((t) => t.type === "SELL");
  const held = mode === "Kept after sale",
    buy = mode === "Buy more";
  const list = held ? sales : p.holdings;
  const h = list.find((v) => (v.id || v.key) === key) || list[0];
  const s = project({
    mode,
    position: h,
    quantity,
    price,
    change,
    total: p.total,
  });
  const costOnly = !held && h?.price == null;
  return (
    <section className="panel stack">
      <h2>What-if simulator</h2>
      <p>
        Hypothetical only · excludes additional fees, taxes and later corporate
        actions. Purchases use existing cash.
      </p>
      <div className="fields">
        <label>
          Scenario
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setKey("");
              setPrice("");
            }}
          >
            {[
              "Price change",
              "Target price",
              "Buy more",
              "Kept after sale",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Position
          <select
            value={h?.id || h?.key || ""}
            onChange={(e) => setKey(e.target.value)}
          >
            {list.map((t) => (
              <option key={t.id || t.key} value={t.id || t.key}>
                {t.symbol} · {t.qty} units {held && t.date}
              </option>
            ))}
          </select>
        </label>
        {buy && (
          <label>
            Additional quantity
            <input
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(+e.target.value)}
            />
          </label>
        )}
        {mode === "Price change" ? (
          <label>
            Change · {change}%
            <input
              type="range"
              min="-100"
              max="200"
              value={change}
              onChange={(e) => setChange(+e.target.value)}
            />
          </label>
        ) : (
          <label>
            {buy ? "Execution" : "Target"} price
            <input
              type="number"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
        )}
      </div>
      {!h ? (
        <Empty>No matching positions or sales.</Empty>
      ) : (
        <Metrics
          rows={[
            [
              held
                ? "Sale price"
                : costOnly
                  ? "Gross average"
                  : "Current price",
              inr(h.price ?? h.grossAvg),
            ],
            [
              buy ? "New average" : "Scenario price",
              inr(buy ? s.average : s.target),
            ],
            [
              held
                ? "Missed upside / avoided drop"
                : buy
                  ? "Purchase cost"
                  : costOnly
                    ? "Change vs average"
                    : "Value change",
              buy ? inr(s.amount) : signed(s.difference),
            ],
            ...(p.total == null && !held && !buy && p.markedHoldings != null
              ? [
                  [
                    "Scenario holdings",
                    s.difference == null
                      ? "—"
                      : inr(
                          new Decimal(p.markedHoldings)
                            .plus(s.difference)
                            .toNumber(),
                        ),
                  ],
                ]
              : [["Scenario portfolio", inr(s.portfolio)]]),
            ...(buy ? [] : [["Position at target", inr(s.amount)]]),
          ]}
        />
      )}
      {p.total == null && h && (
        <p>
          Cash-inclusive projections require a reconciled book and prices for
          all holdings.
        </p>
      )}
      {costOnly && (
        <p>
          Using the recorded gross average as a hypothetical reference. No
          current quote is available.
        </p>
      )}
      {h && s.target == null && (
        <p>
          {buy
            ? "Enter a positive execution price and a whole quantity."
            : "Enter a target price of zero or more."}
        </p>
      )}
      {buy && !p.complete && (
        <p>Cash is unreconciled. Available purchase funds are unknown.</p>
      )}
      {buy && p.complete && s.amount != null && s.amount > p.cash && (
        <p className="notice">
          Insufficient book cash. Additional funding would be required.
        </p>
      )}
    </section>
  );
}
function Watch() {
  const { book, feed, save, connected } = useBook();
  const open = useUI((s) => s.open);
  const [error, setError] = useState("");
  return (
    <>
      <section className="panel">
        <div className="between">
          <h2>Watching</h2>
          <button className="link" onClick={() => open("search")}>
            Search instruments
          </button>
        </div>
        {!book.watch.length && (
          <Empty>Search for an equity or ETF to start monitoring it.</Empty>
        )}
        {book.watch.map((w) => {
          const q = feed.quotes[keyOf(w)];
          return (
            <div className="row" key={w.id}>
              <b>{keyOf(w)}</b>
              <span className="grid gap-1">
                {q?.instrument?.includes("_INDEX|") ? "Index" : "LTP"}{" "}
                {inr(q?.price)}
                <small>
                  Previous close {inr(q?.previous)} · Session close{" "}
                  {inr(q?.sessionBar?.close)}
                </small>
                {q?.time && (
                  <small>
                    {new Date(q.time).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST · Vol {q.volume?.toLocaleString("en-IN") ?? "—"}
                  </small>
                )}
              </span>
              <span>{pct(sessionChange(q))}</span>
              <button
                className="link"
                onClick={() =>
                  open("alerts", { symbol: w.symbol, exchange: w.exchange })
                }
              >
                Set alert
              </button>
              <Edit collection="watch" row={w} />
            </div>
          );
        })}
      </section>
      <section className="panel stack">
        <div className="between">
          <h2>Price alerts</h2>
          <Button onClick={() => open("alerts")}>Add alert</Button>
        </div>
        <p>
          {!feed.configured
            ? "Alerts paused · Upstox token not configured"
            : feed.status === "Market closed"
              ? "Market closed · Alerts resume on fresh trades during normal trading"
              : !connected || feed.status !== "Streaming"
                ? "Background monitoring not confirmed"
                : "Server monitoring · fresh quotes only"}{" "}
          · Percent thresholds use previous close.
        </p>
        {book.alerts.map((a) => (
          <div className="row" key={a.id}>
            <span>
              {keyOf(a)} {a.direction}{" "}
              {a.metric === "price" ? inr(a.target) : pct(a.target)}
            </span>
            <button
              className="link"
              onClick={() =>
                save({
                  collection: "alerts",
                  id: a.id,
                  values: [{ ...a, enabled: !a.enabled }],
                }).catch((e) => setError(e.message))
              }
            >
              {a.enabled ? "Disable" : "Enable"}
            </button>
            <Edit collection="alerts" row={a} />
          </div>
        ))}
        {error}
        <button className="link" onClick={() => open("notifications")}>
          View alert history
        </button>
      </section>
    </>
  );
}
function Journal() {
  const { book, summary } = useBook();
  const [query, setQuery] = useState(""),
    [month, setMonth] = useState(ist().slice(0, 7));
  const start = new Date(month + "-01T00:00Z"),
    days = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
    ).getUTCDate();
  const totals = {};
  const trades = new Map(
    summary.ledger.map((t) => [
      t.id,
      `#${t.sequence} · ${t.type} ${t.symbol} · ${inr(t.price)}`,
    ]),
  );
  const entries = [...book.journal]
    .reverse()
    .filter((j) =>
      Object.entries(j).some(
        ([key, value]) =>
          !["id", "at", "trade"].includes(key) &&
          String(value).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    );
  for (const t of summary.ledger)
    if (t.gain != null && t.date.startsWith(month) && t.date) {
      const d = +t.date.slice(8, 10);
      totals[d] = new Decimal(totals[d] || 0).plus(t.gain).toNumber();
    }
  return (
    <>
      <section className="panel stack">
        <div className="between">
          <h2>Realized P&L</h2>
          <input
            aria-label="Calendar month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
        {summary.ledger.some((t) => t.gain != null && !t.date) && (
          <p>
            Undated sales are included in realized P&amp;L but excluded from
            this calendar.
          </p>
        )}
        {month && (
          <div className="calendar">
            {"Sun Mon Tue Wed Thu Fri Sat".split(" ").map((n) => (
              <b key={n}>{n}</b>
            ))}
            {Array.from({ length: days }, (_, i) => (
              <div
                style={
                  !i ? { gridColumnStart: start.getUTCDay() + 1 } : undefined
                }
                key={i}
              >
                {i + 1}
                <small className={tone(totals[i + 1])}>
                  {totals[i + 1] != null ? signed(totals[i + 1]) : ""}
                </small>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel stack">
        <input
          placeholder="Search journal"
          aria-label="Search journal"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!book.journal.length && (
          <Empty>Use New entry to record your thesis and lessons.</Empty>
        )}
        {!!book.journal.length && !entries.length && (
          <Empty>No matching journal entries.</Empty>
        )}
        {entries.map((j) => (
          <article key={j.id}>
            <div className="row">
              <b>{j.title}</b>
              {date(j.at)}
              <Edit collection="journal" row={j} />
            </div>
            {j.trade && (
              <p>Trade: {trades.get(j.trade) ?? "Deleted transaction"}</p>
            )}
            {Object.entries(j)
              .filter(
                ([k, v]) => v && !["id", "at", "trade", "title"].includes(k),
              )
              .map(([k, v]) => (
                <p key={k}>
                  {k}: {v}
                </p>
              ))}
          </article>
        ))}
      </section>
    </>
  );
}
function Goals() {
  const { book, summary: p } = useBook();
  return (
    <>
      <Metrics
        rows={[
          ["Recorded net deposits", inr(p.capital)],
          ["Investment growth", signed(p.profit)],
          ["Current value", inr(p.total)],
        ]}
      />
      <section className="panel">
        {p.total == null && (
          <p>
            Goal progress requires reconciled transactions and market prices.
            Recorded deposits alone do not establish your current value.
          </p>
        )}
        {!book.goals.length && (
          <Empty>
            Add a milestone to track your portfolio against a custom target.
          </Empty>
        )}
        {book.goals.map((g) => (
          <article key={g.id}>
            <div className="row">
              <b>{g.name}</b>
              {inr(g.target)} ·{" "}
              {p.total == null
                ? "—"
                : pct((p.total / g.target) * 100).replace("+", "")}
              {p.total != null && (
                <span>
                  {p.total >= g.target
                    ? "Target reached"
                    : `${inr(new Decimal(g.target).minus(p.total).toNumber())} remaining`}
                </span>
              )}
              <Edit collection="goals" row={g} />
            </div>
            {p.total != null && (
              <progress
                aria-label={g.name}
                className="w-full"
                value={Math.max(0, p.total)}
                max={g.target}
              />
            )}
          </article>
        ))}
      </section>
    </>
  );
}
