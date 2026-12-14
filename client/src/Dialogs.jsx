import { useState, useEffect, useRef, lazy, Suspense } from "react";

import { useQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { X } from "lucide-react";
import { api, date, inr, pct } from "./utils";
import { useBook, useUI } from "./state";
import { Button } from "./components/ui/button";
import { Account } from "./App";
import { Metrics } from "./Dashboard";
import { ist, types, transaction } from "../../shared/ledger";
import { apply } from "../../shared/workspace";
const Candles = lazy(() => import("./Candles"));
const labels = {
  transactions: "transaction",
  watch: "symbol",
  goals: "goal",
  journal: "entry",
  alerts: "alert",
};
const titles = {
  account: "Your account",
  delete: "Delete record?",
  audit: "Transaction history",
  notifications: "Notifications",
  reported: "Reported balance",
  import: "Import transactions",
  search: "Find an instrument",
  holding: "Position details",
};
export default function Dialogs() {
  const { modal, open } = useUI();
  const ref = useRef();
  useEffect(() => {
    if (modal) ref.current.showModal();
  }, [modal]);
  if (!modal) return null;
  const { kind, record } = modal;
  return (
    <dialog
      key={kind}
      ref={ref}
      onCancel={() => open(null)}
      onClick={(e) => {
        if (e.target === ref.current) open(null);
      }}
      aria-labelledby="dialogTitle"
    >
      <div className="dialogContent">
        <div className="between">
          <h2 id="dialogTitle">
            {titles[kind] || `${record?.id ? "Edit" : "Add"} ${labels[kind]}`}
          </h2>
          <button aria-label="Close" onClick={() => open(null)}>
            <X />
          </button>
        </div>
        <Body kind={kind} record={record} />
      </div>
    </dialog>
  );
}
function Body({ kind, record }) {
  const { book, save, feed, summary } = useBook();
  const open = useUI((s) => s.open);

  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [rows, setRows] = useState([]);

  if (kind === "account") return <Account />;
  if (kind === "holding") {
    record = summary.holdings.find((h) => h.key === record.key) ?? record;
    return (
      <>
        <h3>
          {record.name || record.symbol} · {record.key}
        </h3>
        <Metrics
          rows={[
            ["Quantity", record.qty],
            ["Last traded price", inr(record.price)],
            [
              "Previous close",
              inr(record.previous),
              "Prior session close from Upstox V3",
            ],
            [
              "Session close",
              inr(record.sessionBar?.close),
              record.sessionBar?.time ??
                "Available after the exchange closes and publishes a dated daily bar",
            ],
            ["Gross average", inr(record.grossAvg)],
            ["With recorded fees", inr(record.avg)],
            ["FIFO basis", inr(record.invested)],
            ["Return", pct(record.returnPct)],
            ["Weight", pct(record.weight).replace("+", "")],
            [
              "Volume",
              record.volume?.toLocaleString("en-IN") ?? "—",
              record.volumeTime
                ? `As of ${new Date(record.volumeTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
                : undefined,
            ],
          ]}
        />
        <p>
          {record.source || "No quote"}{" "}
          {record.time &&
            new Date(record.time).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            }) + " IST"}
        </p>
        {feed.configured ? (
          <Suspense fallback="Loading chart…">
            <Candles holding={record} />
          </Suspense>
        ) : (
          <p>Daily candles require an Upstox Analytics Token.</p>
        )}
        <Button
          onClick={() =>
            open("transactions", {
              symbol: record.symbol,
              exchange: record.exchange,
              asset: record.asset,
              type: "SELL",
            })
          }
        >
          Record sale
        </Button>
      </>
    );
  }
  if (kind === "search") return <Find />;
  const notifications = feed.notice
    ? [feed.notice, ...book.notifications]
    : book.notifications;
  if (kind === "audit" || kind === "notifications")
    return (
      <>
        {!(kind === "audit" ? book.audit : notifications).length && (
          <p>No activity yet.</p>
        )}
        {kind === "audit"
          ? book.audit.map((a, i) => (
              <details key={i}>
                <summary>
                  {date(a.at)} · {a.action} {a.items.length || 1}
                </summary>
                <pre>{JSON.stringify(a, null, 2)}</pre>
              </details>
            ))
          : notifications.map((n, i) =>
              n.message ? (
                <p key={i}>{n.message}</p>
              ) : (
                <p key={i}>
                  {n.symbol} {n.direction} {n.target} ·{" "}
                  {n.metric === "price" ? inr(n.value) : pct(n.value)} ·{" "}
                  {new Date(n.at).toLocaleString()}
                </p>
              ),
            )}
      </>
    );
  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (kind === "alerts" && record?.id) fields.enabled = record.enabled;
    setBusy(true);
    setError("");
    try {
      if (kind === "delete") await save({ ...record, remove: true });
      else if (kind === "import")
        await save({ collection: "transactions", values: rows });
      else
        await save({
          collection: kind,
          id: record?.id,
          values: [kind === "reported" ? fields.amount : fields],
        });
      open(null);
    } catch (e) {
      setError(e.issues?.[0]?.message || e.message);
    } finally {
      setBusy(false);
    }
  }
  async function read(file) {
    setRows([]);
    setError("");
    if (!file) return;
    try {
      if (file.size > 1000000) throw Error("Maximum 1 MB");
      const result = Papa.parse(await file.text(), {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (h) => h.trim(),
      });
      if (result.errors.length) throw Error(result.errors[0].message);
      const entries = result.data.map((v, i) => {
        const parsed = transaction.safeParse(
          Object.fromEntries(
            Object.entries(v).filter(([, value]) => value.trim() !== ""),
          ),
        );
        if (!parsed.success)
          throw Error(`Row ${i + 2}: ${parsed.error.issues[0].message}`);
        return parsed.data;
      });
      apply(book, { collection: "transactions", values: entries });
      setRows(entries);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      {kind === "delete" ? (
        <p>
          This removes the selected record and recalculates affected balances.
        </p>
      ) : kind === "import" ? (
        <>
          <p>
            Up to 500 rows. Required columns: type, price; include symbol and
            qty for trades. Times in IST. Review all rows before confirming.
          </p>
          <input
            aria-label="CSV file"
            type="file"
            accept=".csv"
            onChange={(e) => read(e.target.files[0])}
          />
          {rows.map((r, i) => (
            <small key={i}>
              {r.date || "Review date"} · {r.type} {r.symbol} {r.qty} ×{" "}
              {inr(r.price)} · fees {inr(r.brokerage + r.tax + r.charges)}
            </small>
          ))}
        </>
      ) : kind === "reported" ? (
        <label>
          Cash reported by broker (₹)
          <input
            name="amount"
            required
            type="number"
            step=".01"
            defaultValue={book.reported}
          />
        </label>
      ) : (
        <Fields kind={kind} record={record || {}} />
      )}

      {error && (
        <p role="alert" className="down">
          {error}
        </p>
      )}
      <Button
        disabled={busy || (kind === "import" && !rows.length)}
        variant={kind === "delete" ? "danger" : "default"}
      >
        {busy
          ? "Saving…"
          : kind === "delete"
            ? "Confirm delete"
            : kind === "import"
              ? `Import ${rows.length} rows`
              : "Save"}
      </Button>
    </form>
  );
}
function Fields({ kind, record }) {
  const { book } = useBook();
  const [type, setType] = useState(record.type || "BUY");
  const input = (key, label, type = "text", value = "", required = false) => (
    <label key={key}>
      {label}
      <input
        name={key}
        type={type}
        step={key === "qty" ? "1" : type === "number" ? "0.01" : undefined}
        min={key === "qty" ? 1 : undefined}
        required={required}
        defaultValue={record[key] ?? value}
      />
    </label>
  );
  const select = (key, label, list) => (
    <label>
      {label}
      <select
        name={key}
        defaultValue={record[key]}
        onChange={key === "type" ? (e) => setType(e.target.value) : undefined}
      >
        {list.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  const instrument = (
    <>
      {input("symbol", "Symbol", "text", "", true)}
      {select("exchange", "Exchange", ["NSE", "BSE"])}
    </>
  );
  if (kind === "goals")
    return (
      <>
        {input("name", "Goal name", "text", "", true)}
        {input("target", "Target (₹)", "number", "", true)}
      </>
    );
  if (kind === "journal")
    return (
      <>
        {input("title", "Title", "text", "", true)}
        <label>
          Linked transaction
          <select name="trade" defaultValue={record.trade}>
            <option value="">None</option>
            {book.transactions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.date} · {t.type} {t.symbol} {t.qty} × {t.price}
              </option>
            ))}
          </select>
        </label>
        <div className="fields">
          {Object.entries({
            entry: "Entry reason",
            exit: "Exit reason",
            thesis: "Investment thesis",
            target: "Expected target",
            risk: "Risk tolerance",
            emotion: "Emotional state",
            lessons: "Mistakes & lessons",
            notes: "Notes",
          }).map(([k, v]) => (
            <label key={k}>
              {v}
              <textarea name={k} defaultValue={record[k]} />
            </label>
          ))}
        </div>
      </>
    );
  if (kind !== "transactions")
    return (
      <div className="fields">
        {instrument}
        {kind === "alerts" && (
          <>
            {select("direction", "Direction", ["above", "below"])}
            {select("metric", "Metric", ["price", "percent"])}
            {input("target", "Threshold", "number", "", true)}
          </>
        )}
      </div>
    );
  const action = ["SPLIT", "BONUS"].includes(type),
    trade = action || ["BUY", "SELL"].includes(type);
  return (
    <>
      <div className="fields">
        {select("type", "Type", types)}
        {input("date", "Date & time (IST)", "datetime-local", ist())}
        {!record.date && record.id && (
          <small>Recorded order is preserved until all dates are known.</small>
        )}
        {(trade || type === "DIVIDEND") && instrument}
        {trade && (
          <>
            {select("asset", "Asset", ["Equity", "ETF"])}
            {input(
              "qty",
              type === "SPLIT"
                ? "Multiplier"
                : type === "BONUS"
                  ? "New units awarded"
                  : "Quantity",
              "number",
              1,
              true,
            )}
          </>
        )}
        {action ? (
          <input type="hidden" name="price" value="0" />
        ) : (
          input(
            "price",
            trade ? "Price per unit (₹)" : "Amount (₹)",
            "number",
            "",
            true,
          )
        )}
        {input("brokerage", "Brokerage", "number", 0)}
        {input("tax", "Taxes", "number", 0)}
        {input("charges", "Other charges", "number", 0)}
        {input("broker", "Broker")}
        {input("reference", "External reference")}
        {input("cashBefore", "Statement cash before (optional)", "number")}
      </div>
      <label>
        Notes
        <textarea name="notes" defaultValue={record.notes} />
      </label>
      {record.review && (
        <small>
          Charges shown are recorded amounts only. Zero means no charge
          recorded, not a confirmed absence of fees.
        </small>
      )}
      <label className="check">
        <input
          type="checkbox"
          name="review"
          value="true"
          defaultChecked={record.review}
        />
        Needs reconciliation
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="unverifiedPrice"
          value="true"
          defaultChecked={record.unverifiedPrice}
        />
        Price unverified
      </label>
    </>
  );
}
export function Find() {
  const [q, setQ] = useState("");
  const open = useUI((s) => s.open);
  const { data, error, isFetching } = useQuery({
    queryKey: ["search", q],
    enabled: !!q,
    queryFn: () => api("instruments?q=" + encodeURIComponent(q)),
    retry: false,
  });
  const matches = data;
  return (
    <>
      <input
        autoFocus
        aria-label="Symbol search"
        placeholder="Search by symbol"
        value={q}
        onChange={(e) =>
          setQ(e.target.value.toUpperCase().replace(/[^A-Z0-9&._-]/g, ""))
        }
      />
      {matches?.length === 0 && (
        <p>No match. Check the exchange symbol or enter it manually.</p>
      )}
      {isFetching ? "Searching…" : error?.message}
      {matches?.map((m) => (
        <div className="between" key={m.exchange + m.symbol}>
          <span>
            {m.symbol} · {m.exchange}
            <small>{m.name}</small>
          </span>
          <button className="link" onClick={() => open("watch", m)}>
            Watch
          </button>
          {!m.instrument.startsWith("NSE_INDEX|") && (
            <button className="link" onClick={() => open("transactions", m)}>
              Record
            </button>
          )}
        </div>
      ))}
      <Button onClick={() => open("watch", { symbol: q })}>
        Add symbol manually
      </Button>
    </>
  );
}
