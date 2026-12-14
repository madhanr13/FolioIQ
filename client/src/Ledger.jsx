import { useState } from "react";
import {
  ArrowUpDown,
  Upload,
  History,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";
import Papa from "papaparse";
import { useBook, useUI } from "./state";
import { colors, inr, signed, pct, tone } from "./utils";
import { Button } from "./components/ui/button";
import { ViewAll, Metrics } from "./Dashboard";
import { types } from "../../shared/ledger";
export function exportCSV(rows) {
  const csv = Papa.unparse(
    rows.map((t) =>
      Object.fromEntries(
        Object.entries(t).filter(([key]) => !["id", "at"].includes(key)),
      ),
    ),
    { escapeFormulae: true },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "folioiq-transactions.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Edit({ collection, row }) {
  const open = useUI((s) => s.open);
  return (
    <div className="actions">
      <button aria-label="Edit" onClick={() => open(collection, row)}>
        <Pencil />
      </button>
      <button
        aria-label="Delete"
        onClick={() => open("delete", { collection, id: row.id })}
      >
        <Trash2 />
      </button>
    </div>
  );
}
export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}
export function Holdings({ preview = false }) {
  const {
    summary: { holdings },
  } = useBook();
  const open = useUI((s) => s.open);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All");
  const [sort, setSort] = useState([
    holdings.some((h) => h.value == null) ? "grossCost" : "value",
    -1,
  ]);
  const items = holdings
    .filter(
      (h) =>
        (filter === "All" || [h.asset, h.exchange].includes(filter)) &&
        `${h.name} ${h.symbol}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => {
      const left = a[sort[0]],
        right = b[sort[0]];
      if (left == null || right == null)
        return Number(left == null) - Number(right == null);
      return (
        sort[1] *
        (typeof left === "string" ? left.localeCompare(right) : left - right)
      );
    });
  const columns = [
    ["Instrument", "symbol"],
    ["Qty", "qty"],
    ["Gross avg.", "grossAvg"],
    ["Gross cost", "grossCost"],
    ["LTP", "price"],
    ["Day change", "day"],
    ["Current value", "value"],
    ["P&L", "pnl"],
    ["Return", "returnPct"],
  ];
  if (!preview)
    columns.push(
      ["Previous close", "previous"],
      ["Session close", "sessionClose"],
      ["Volume", "volume"],
      ["FIFO cost", "invested"],
      ["Weight", "weight"],
    );
  return (
    <section className="panel tablePanel">
      <div className="between sectionHead">
        <h2>
          {preview ? "Top holdings" : "Active holdings"}{" "}
          <span className="count">{holdings.length}</span>
        </h2>
        {preview ? (
          <ViewAll to="/holdings" />
        ) : (
          <div className="actions">
            <input
              aria-label="Search holdings"
              placeholder="Search holdings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Filter holdings"
              onChange={(e) => setFilter(e.target.value)}
            >
              {["All", "Equity", "ETF", "NSE", "BSE"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!items.length ? (
        <Empty>
          No matching holdings. Record a purchase to open a position.
        </Empty>
      ) : (
        <div className={preview ? "scroll" : "scroll positions"}>
          <table>
            <thead>
              <tr>
                {columns.map(([name, key]) => (
                  <th
                    key={key}
                    aria-sort={
                      key === sort[0]
                        ? sort[1] === 1
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    <button
                      onClick={() =>
                        setSort([key, key === sort[0] ? -sort[1] : 1])
                      }
                    >
                      {name} <ArrowUpDown />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.slice(0, preview ? 5 : undefined).map((h, i) => (
                <tr
                  key={h.key}
                  onClick={() => open("holding", h)}
                  className="clickable"
                >
                  <td>
                    <button className="instrument" title={h.name}>
                      <span style={{ "--ticker": colors[i % colors.length] }}>
                        {h.symbol.slice(0, 2)}
                      </span>
                      <div>
                        {h.symbol}
                        <small>
                          {preview && h.name
                            ? h.name
                            : h.exchange + " · " + h.asset}
                        </small>
                      </div>
                    </button>
                  </td>
                  <td>{h.qty}</td>
                  <td>
                    {inr(h.grossAvg)}
                    {h.unverifiedPrice && (
                      <small className="pending">Unverified</small>
                    )}
                  </td>
                  <td>{inr(h.grossCost)}</td>
                  <td>
                    {inr(h.price)}
                    {!preview && h.time && (
                      <small>
                        {new Date(h.time).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}{" "}
                        IST
                      </small>
                    )}
                  </td>
                  <td className={tone(h.day)}>{pct(h.day)}</td>
                  <td>{inr(h.value)}</td>
                  <td className={tone(h.pnl)}>{signed(h.pnl)}</td>
                  <td className={tone(h.returnPct)}>{pct(h.returnPct)}</td>
                  {!preview && (
                    <>
                      <td>{inr(h.previous)}</td>
                      <td>{inr(h.sessionBar?.close)}</td>
                      <td>{h.volume?.toLocaleString("en-IN") ?? "—"}</td>
                      <td>{inr(h.invested)}</td>
                      <td>{pct(h.weight).replace("+", "")}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export function Transactions({ preview = false }) {
  const { summary: p, book } = useBook();
  const open = useUI((s) => s.open);
  const [filter, setFilter] = useState("");
  const list = [...p.ledger]
    .reverse()
    .filter((t) => !filter || filter === t.type);
  return (
    <>
      {!preview && (
        <Metrics
          rows={[
            ["Ledger cash", inr(p.cash)],
            [
              "Reported balance",
              <button
                key="balance"
                className="link"
                onClick={() => open("reported")}
              >
                {book.reported == null ? "Record balance" : inr(book.reported)}
                <Pencil />
              </button>,
            ],
            [
              "Unreconciled",
              book.reported == null ? "—" : signed(book.reported - p.cash),
            ],
            ["Recorded charges", inr(p.fees)],
          ]}
        />
      )}
      {!preview && p.statement != null && (
        <section className="panel stack">
          <h2>Statement reconciliation</h2>
          <p>
            From the last recorded cash checkpoint, known movements imply{" "}
            <b>{inr(p.statement)}</b>.{" "}
            {book.reported != null && (
              <>
                Reported minus expected:{" "}
                <b>{signed(book.reported - p.statement)}</b>.
              </>
            )}{" "}
            This comparison does not post missing fees or deposits.
          </p>
        </section>
      )}
      <section className="panel tablePanel">
        <div className="between sectionHead">
          <h2>{preview ? "Recent transactions" : "Cash ledger"}</h2>
          {preview ? (
            <ViewAll to="/transactions" />
          ) : (
            <div className="actions">
              <select
                aria-label="Transaction type"
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">All types</option>
                {types.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <Button variant="outline" onClick={() => open("audit")}>
                <History />
                Audit
              </Button>
              <Button variant="outline" onClick={() => open("import")}>
                <Upload />
                Import CSV
              </Button>
            </div>
          )}
        </div>
        {!list.length ? (
          <Empty>
            {p.ledger.length ? (
              "No transactions match this filter."
            ) : (
              <button className="link" onClick={() => open("transactions")}>
                <Plus />
                Record your first transaction
              </button>
            )}
          </Empty>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Date · IST",
                    "Instrument",
                    "Type",
                    "Qty",
                    "Price / amount",
                    ...(preview ? [] : ["Known charges"]),
                    "Cash flow",
                    "Balance",
                    ...(preview || p.statement == null
                      ? []
                      : ["From checkpoint"]),
                    ...(preview ? [] : ["Actions"]),
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.slice(0, preview ? 5 : undefined).map((t) => (
                  <tr key={t.id}>
                    <td>
                      {t.date.replace("T", " ") || `#${t.sequence} · Undated`}
                      {(t.review || t.unverifiedPrice || !t.date) && (
                        <small>Needs review</small>
                      )}
                    </td>
                    <td>{t.symbol || "Cash"}</td>
                    <td>{t.type}</td>
                    <td>{t.qty}</td>
                    <td>{inr(t.price)}</td>
                    {!preview && (
                      <td>{t.review && !t.cost ? "Pending" : inr(t.cost)}</td>
                    )}
                    <td className={tone(t.change)}>{signed(t.change)}</td>
                    <td>{inr(t.balance)}</td>
                    {!preview && p.statement != null && (
                      <td>{inr(t.statement)}</td>
                    )}
                    {!preview && (
                      <td>
                        <Edit collection="transactions" row={t} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
